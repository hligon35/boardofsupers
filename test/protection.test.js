import test from 'node:test';
import assert from 'node:assert/strict';
import { database } from '../test-support/database.js';
import { limitIp, limitDelivery, digest } from '../src/contact-protection.js';
import { createUnsubscribe, unsubscribe } from '../src/unsubscribe.js';
import { confirmationEmail } from '../src/campaign-email.js';
import { saveSubscriber, adminApi } from '../src/admin-api.js';
import { handleRequest } from '../src/worker.js';
import { readFileSync } from 'node:fs';
const origin = 'https://bcharles4supervisor.com';
const allow = { limit: async () => ({ success: true }) };
test('IP limiter runs before validation providers; missing/error bindings fail closed', async () => {
 const req = new Request(origin + '/api/contact', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1' }, body: '{}' });
 let key;
 const response = await limitIp(req, { CONTACT_LIMIT: { async limit(data) { key = data.key; return { success: false }; } } });
 assert.equal(response.status, 429); assert.equal(response.headers.get('Retry-After'), '60');
 assert.equal(key.length, 64); assert(!key.includes('192.0.2.1'));
 assert.equal((await limitIp(req, {})).status, 503);
 assert.equal((await limitIp(req, { CONTACT_LIMIT: { limit() { throw new Error(); } } })).status, 503);
 const db = database();
 const env = { CAMPAIGN_DB: db, CONTACT_LIMIT: { limit: async () => ({ success: false }) }, RECIPIENT_LIMIT: allow, EMAIL: { send: () => assert.fail() }, CONTACT_RECIPIENT_EMAIL: 'campaign-inbox@example.com', CAMPAIGN_EMAIL: 'campaign-inbox@example.com', TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret' };
 assert.equal((await handleRequest(req, env, () => assert.fail())).status, 429);
 db.sqlite.close();
});
test('per-recipient quota is case-insensitive, survives new environments and resets the next UTC day', async () => {
 const db = database(); const env = { CAMPAIGN_DB: db, RECIPIENT_LIMIT: allow }; const now = Date.parse('2026-12-08T12:00:00Z');
 for (let i = 0; i < 3; i++) assert.equal(await limitDelivery('resident@example.com', { ...env }, now), null);
 const response = await limitDelivery('RESIDENT@EXAMPLE.COM', env, now);
 assert.equal(response.status, 429); assert.equal(response.headers.get('Retry-After'), '43200');
 assert.equal(await limitDelivery('other@example.com', env, now), null);
 assert.equal(await limitDelivery('resident@example.com', env, now + 86400000), null);
 assert(!JSON.stringify(db.sqlite.prepare('SELECT * FROM contact_quotas').all()).includes('@'));
 db.sqlite.close();
});
test('campaign daily cap prevents excess sends; recipient edge limits and database failures also block', async () => {
 const db = database(); const now = Date.parse('2026-12-08T12:00:00Z');
 db.sqlite.prepare('INSERT INTO contact_quotas VALUES (?, ?, ?)').run('campaign:2026-12-08', 450, now + 86400000);
 assert.equal((await limitDelivery('resident@example.com', { CAMPAIGN_DB: db, RECIPIENT_LIMIT: allow }, now)).status, 429);
 assert.equal((await limitDelivery('resident@example.com', { CAMPAIGN_DB: db, RECIPIENT_LIMIT: { limit: async () => ({ success: false }) } }, now)).status, 429);
 assert.equal((await limitDelivery('resident@example.com', { RECIPIENT_LIMIT: allow }, now)).status, 503);
 db.sqlite.close();
});
test('unsubscribe GET/HEAD never change consent; POST is idempotent and active exports exclude opt-outs', async () => {
 const db = database(); const env = { CAMPAIGN_DB: db };
 await saveSubscriber(db, { name: 'Resident', email: 'resident@example.com' });
 const links = await createUnsubscribe(db, 'resident@example.com');
 const token = new URL(links.unsubscribeUrl).searchParams.get('token');
 assert(!links.unsubscribeUrl.includes('@'));
 const stored = db.sqlite.prepare('SELECT * FROM unsubscribe_tokens').get();
 assert.equal(stored.token_hash, await digest(token)); assert.notEqual(stored.token_hash, token);
 for (const method of ['GET', 'HEAD']) {
  const response = await unsubscribe(new Request(links.unsubscribeUrl, { method }), env);
  assert.equal(response.status, 200); assert.match(response.headers.get('Cache-Control'), /no-store/); assert.match(response.headers.get('Referrer-Policy'), /no-referrer/);
  assert.equal(db.sqlite.prepare('SELECT unsubscribed_at FROM subscribers').get().unsubscribed_at, null);
 }
 const post = () => new Request(origin + '/api/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) });
 assert.equal((await unsubscribe(post(), env)).status, 200);
 const original = db.sqlite.prepare('SELECT * FROM subscribers').get();
 assert(original.unsubscribed_at);
 assert.equal((await unsubscribe(post(), env)).status, 200);
 assert.equal(db.sqlite.prepare('SELECT unsubscribed_at FROM subscribers').get().unsubscribed_at, original.unsubscribed_at);
 const list = await adminApi(new Request(origin + '/api/admin/subscribers'), env, { email: 'owner@example.com' });
 assert.equal((await list.json()).total, 0);
 const csv = await adminApi(new Request(origin + '/api/admin/subscribers/export'), env, { email: 'owner@example.com' });
 assert(!(await csv.text()).includes('resident@example.com'));
 // A fresh explicit consent request can reactivate; a duplicate active signup does not replace consent.
 await saveSubscriber(db, { name: 'Resident', email: 'resident@example.com' });
 assert.equal(db.sqlite.prepare('SELECT unsubscribed_at FROM subscribers').get().unsubscribed_at, null);
 db.sqlite.close();
});
test('one-click POST needs the bearer token and RFC body; malformed/oversized requests do not unsubscribe', async () => {
 const db = database(); const env = { CAMPAIGN_DB: db };
 await saveSubscriber(db, { name: 'Resident', email: 'resident@example.com' });
 const links = await createUnsubscribe(db, 'resident@example.com');
 const post = (body, url = links.oneClickUrl, type = 'application/x-www-form-urlencoded') => new Request(url, { method: 'POST', headers: { 'Content-Type': type }, body });
 for (const [body, status] of [['token=bad', 400], ['x'.repeat(1025), 413]]) assert.equal((await unsubscribe(post(body), env)).status, status);
 assert.equal((await unsubscribe(post('List-Unsubscribe=One-Click', origin + '/api/unsubscribe?token=' + 'a'.repeat(64)), env)).status, 400);
 assert.equal((await unsubscribe(post('{}', links.oneClickUrl, 'application/json'), env)).status, 415);
 assert.equal(db.sqlite.prepare('SELECT unsubscribed_at FROM subscribers').get().unsubscribed_at, null);
 assert.equal((await unsubscribe(post('List-Unsubscribe=One-Click'), env)).status, 200);
 assert(db.sqlite.prepare('SELECT unsubscribed_at FROM subscribers').get().unsubscribed_at);
 assert.equal((await unsubscribe(new Request(links.unsubscribeUrl), {})).status, 503);
 db.sqlite.close();
});
test('confirmations have campaign styling, plain text and working list headers without reflecting visitor content', () => {
 for (const interest of ['concern', 'volunteer', 'updates']) {
  const message = confirmationEmail({ interest, unsubscribeUrl: origin + '/unsubscribe?token=' + 'a'.repeat(64), oneClickUrl: origin + '/api/unsubscribe?token=' + 'a'.repeat(64) });
  assert.match(message.html, /#102b41/); assert.match(message.html, /#d5ac60/);
  assert.match(message.html, /Unsubscribe from campaign updates/); assert.match(message.text, /https:\/\//);
  assert.equal(message.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.match(message.headers['List-Unsubscribe'], /^<https:\/\//);
  assert.match(message.html, interest === 'updates' ? /You are subscribed/ : /does not subscribe you/);
 }
});
test('production assets enforce public CSP, cache policy and real 404s without indexing unsubscribe pages', async () => {
 const headers = readFileSync(new URL('../_headers', import.meta.url), 'utf8');
 assert.match(headers, /frame-src https:\/\/challenges.cloudflare.com/);
 assert.match(headers, /static.cloudflareinsights.com/); assert.match(headers, /object-src 'none'/);
 assert.doesNotMatch(headers, /script-src[^;]*unsafe-inline/);
 const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
 assert(!source.includes('<script>')); assert(source.includes('application/ld+json'));
 const response = await handleRequest(new Request(origin + '/missing-page'), { ASSETS: { fetch: () => assert.fail() } });
 assert.equal(response.status, 404); assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
 const unsubscribePage = await handleRequest(new Request(origin + '/unsubscribe'), {});
 assert.match(unsubscribePage.headers.get('X-Robots-Tag'), /noindex/);
});
