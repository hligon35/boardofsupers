import test from 'node:test';
import assert from 'node:assert/strict';
import { database } from '../test-support/database.js';
import worker, { handleRequest } from '../src/worker.js';
const env = { CAMPAIGN_DB: database(), CONTACT_LIMIT: { limit: async () => ({ success: true }) }, RECIPIENT_LIMIT: { limit: async () => ({ success: true }) }, EMAIL: { send: async () => assert.fail('Unexpected email delivery') }, MAIL_FROM: 'campaign@bcharles4supervisor.com', TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'secret-key', CAMPAIGN_EMAIL: 'campaign-inbox@example.com', CONTACT_RECIPIENT_EMAIL: 'campaign-inbox@example.com', ASSETS: { fetch: async () => new Response('asset') } };
const valid = { name: 'Test Resident', email: 'resident@example.com', interest: 'concern', message: 'Please review road capacity.', consent: true, updatesConsent: false, token: 'challenge', website: '' };
const request = (data = valid, headers = {}) => new Request('https://campaign.example/api/contact', { method: 'POST', headers: { 'CF-Connecting-IP': '192.0.2.1', Origin: 'https://campaign.example', 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });
// Bind each test's mock mail provider independently from its Turnstile fetcher.
async function runRequest(request, settings, fetcher) {
 const temporary = settings.CAMPAIGN_DB === env.CAMPAIGN_DB ? database() : null;
 const configured = { ...settings, ...(temporary ? { CAMPAIGN_DB: temporary } : {}), ...(fetcher?.emailBinding ? { EMAIL: fetcher.emailBinding } : {}) };
 try { return await handleRequest(request, configured, fetcher); }
 finally { temporary?.sqlite.close(); }
}
function provider({ challenge = {}, campaignFail = false, replyFail = false, missingReceipt = false } = {}) {
 const calls = [];
 const fetcher = async (url, options) => {
  const data = JSON.parse(options.body); calls.push({ url, data });
  assert(url.includes('siteverify'), 'Only Turnstile should use HTTP fetch');
  return Response.json({ success: true, hostname: 'campaign.example', action: 'contact', ...challenge });
 };
 fetcher.emailBinding = { async send(data) {
  calls.push({ binding: 'EMAIL', data });
  const fail = data.to[0] === env.CONTACT_RECIPIENT_EMAIL ? campaignFail : replyFail;
  if (fail) throw Object.assign(new Error('provider error'), { code: 'E_DELIVERY_FAILED' });
  return missingReceipt ? {} : { messageId: 'message-id' };
 } };
 return { calls, fetcher };
}
test('campaign notification and reply use separate recipients and reply-to addresses', async () => {
 const mock = provider(); const response = await runRequest(request(), env, mock.fetcher);
 assert.deepEqual(await response.json(), { ok: true, autoReplySent: true });
 assert.equal(mock.calls.length, 3);
 const campaign = mock.calls[1].data, reply = mock.calls[2].data;
 assert.deepEqual(campaign.to, [env.CONTACT_RECIPIENT_EMAIL]); assert.equal(campaign.replyTo, valid.email);
 assert(campaign.text.includes(valid.message)); assert(campaign.text.includes('permission: No'));
 assert.deepEqual(reply.to, [valid.email]); assert.equal(reply.replyTo, env.CAMPAIGN_EMAIL);
 assert(!reply.text.includes(valid.message));
});
test('volunteer and update requests work; explicit update permission is required', async () => {
 for (const interest of ['volunteer', 'updates']) {
  const mock = provider();
  const response = await runRequest(request({ ...valid, interest, message: '', updatesConsent: interest === 'updates' }), { ...env, CAMPAIGN_DB: database() }, mock.fetcher);
  assert.equal(response.status, 200);assert(mock.calls[1].data.text.includes(interest === 'updates' ? 'permission: Yes' : 'permission: No'));
 }
 assert.equal((await runRequest(request({ ...valid, interest: 'updates', updatesConsent: false }), env, () => assert.fail())).status, 400);
});
test('invalid inputs, spam trap and missing consent never reach a provider', async () => {
 for (const patch of [{ name: '' }, { name: 'bad\nname' }, { email: 'bad\n@address.com' }, { interest: '__proto__' }, { message: '' }, { message: 'a'.repeat(5001) }, { consent: false }, { token: '' }, { website: 'spam.example' }]) {
  assert.equal((await runRequest(request({ ...valid, ...patch }), env, () => assert.fail())).status, 400);
 }
 for (const data of [null, [], 'text']) assert.equal((await runRequest(request(data), env, () => assert.fail())).status, 400);
});
test('rejects foreign origins, absent origins, wrong methods, and oversized requests', async () => {
 assert.equal((await runRequest(request(valid, { Origin: 'https://other.example' }), env)).status, 403);
 const noOrigin = request();noOrigin.headers.delete('Origin');assert.equal((await runRequest(noOrigin, env)).status, 403);
 assert.equal((await runRequest(new Request('https://campaign.example/api/contact'), env)).status, 405);
 assert.equal((await runRequest(request({ ...valid, message: 'a'.repeat(20001) }), env)).status, 400);
 assert.equal((await runRequest(request(valid, { 'Content-Type': 'text/plain' }), env)).status, 415);
});
test('fails closed when delivery or security is unconfigured; config exposes no secrets', async () => {
 const response = await runRequest(new Request('https://campaign.example/api/contact/config'), env);
 assert.deepEqual(await response.json(), { available: true, siteKey: 'site-key', updatesAvailable: true });
 const missing = { ...env, EMAIL: undefined };
 assert.equal((await runRequest(request(), missing)).status, 503);
 const config = await runRequest(new Request('https://campaign.example/api/contact/config'), missing);
 assert.deepEqual(await config.json(), { available: false, siteKey: null, updatesAvailable: true });
});
test('invalid, wrong-host and wrong-action challenges cannot send email', async () => {
 for (const challenge of [{ success: false }, { hostname: 'other.example' }, { action: 'other' }]) {
  const mock = provider({ challenge });assert.equal((await runRequest(request(), env, mock.fetcher)).status, 400);assert.equal(mock.calls.length, 1);
 }
 assert.equal((await runRequest(request(), env, async () => { throw new Error('network'); })).status, 503);
});
test('campaign provider failure reports error and does not send misleading auto reply', async () => {
 const mock = provider({ campaignFail: true });
 assert.equal((await runRequest(request(), env, mock.fetcher)).status, 502);assert.equal(mock.calls.length, 2);
});
test('auto reply failure preserves successful submission and prevents request to resubmit', async () => {
 const mock = provider({ replyFail: true });const response = await runRequest(request(), env, mock.fetcher);
 assert.equal(response.status, 200);assert.deepEqual(await response.json(), { ok: true, autoReplySent: false });
});
test('Cloudflare entrypoint does not use its execution context as a fetch function', async () => {
 const original = globalThis.fetch; const mock = provider();globalThis.fetch = mock.fetcher;
 try { const response = await worker.fetch(request(), { ...env, EMAIL: mock.fetcher.emailBinding }, { waitUntil() {} });assert.equal(response.status, 200);assert.equal(mock.calls.length, 3); }
 finally { globalThis.fetch = original; }
});
test('unknown API paths return JSON 404; public pages use asset binding', async () => {
 assert.equal((await runRequest(new Request('https://campaign.example/api/missing'), env)).status, 404);
 assert.equal(await (await runRequest(new Request('https://campaign.example/'), env)).text(), 'asset');
});

test('only explicitly consented update requests persist; normalized duplicates keep original consent', async () => {
 const db = database(); const configured = { ...env, CAMPAIGN_DB: db };
 for (const interest of ['concern', 'volunteer', 'updates']) {
  const response = await runRequest(request({ ...valid, interest, email: 'Resident@Example.com', updatesConsent: interest === 'updates' }), configured, provider().fetcher);
  assert.equal(response.status, 200);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM subscribers').get().total, interest === 'updates' ? 1 : 0);
 }
 const original = db.sqlite.prepare('SELECT * FROM subscribers').get();
 assert.equal(original.email, 'resident@example.com');
 assert.equal(original.consent_version, 'campaign-updates-v1');
 await runRequest(request({ ...valid, interest: 'updates', updatesConsent: true, name: 'Changed' }), configured, provider().fetcher);
 assert.deepEqual(db.sqlite.prepare('SELECT * FROM subscribers').get(), original);
 db.sqlite.close();
});
test('invalid security or consent cannot persist subscribers', async () => {
 const db = database(); const configured = { ...env, CAMPAIGN_DB: db };
 const data = { ...valid, interest: 'updates', updatesConsent: true };
 assert.equal((await runRequest(request({ ...data, updatesConsent: false }), configured, provider().fetcher)).status, 400);
 assert.equal((await runRequest(request(data), configured, provider({ challenge: { success: false } }).fetcher)).status, 400);
 assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM subscribers').get().total, 0);
 db.sqlite.close();
});
test('update storage must succeed; notification failures do not undo a stored sign-up', async () => {
 const data = { ...valid, interest: 'updates', updatesConsent: true };
 assert.equal((await runRequest(request(data), { ...env, CAMPAIGN_DB: undefined }, () => assert.fail())).status, 503);
 const db = database();
 const response = await runRequest(request(data), { ...env, CAMPAIGN_DB: db }, provider({ campaignFail: true, replyFail: true }).fetcher);
 assert.deepEqual(await response.json(), { ok: true, autoReplySent: false, subscribed: true });
 assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS total FROM subscribers').get().total, 1);
 db.sqlite.exec('DROP TABLE subscribers');
 const failed = provider();
 assert.equal((await runRequest(request(data), { ...env, CAMPAIGN_DB: db }, failed.fetcher)).status, 503);
 assert.equal(failed.calls.length, 1);
 db.sqlite.close();
});

test('malformed emails return a field error before Turnstile, storage or mail', async () => {
 for (const email of ['plain', 'a@example', 'a@@example.com', '.a@example.com', 'a..b@example.com', 'a@-example.com', 'a@example_.com', 'a@example..com', 'a@example.com,other@example.com', 'a@example.com\r\nBcc: other@example.com', 'a'.repeat(65) + '@example.com']) {
  const response = await runRequest(request({ ...valid, email }), env, () => assert.fail('Invalid addresses must not reach a provider'));
  assert.equal(response.status, 400, email);
  assert.equal((await response.json()).field, 'email');
 }
});
test('valid addresses normalize spaces/domain, preserve plus tags and use private runtime routing', async () => {
 const mock = provider();
 const response = await runRequest(request({ ...valid, email: ' Resident+Roads@EXAMPLE.COM ' }), env, mock.fetcher);
 assert.equal(response.status, 200);
 assert.deepEqual(mock.calls[1].data.to, [env.CONTACT_RECIPIENT_EMAIL]);
 assert.equal(mock.calls[1].data.replyTo, 'Resident+Roads@example.com');
 assert.deepEqual(mock.calls[2].data.to, ['Resident+Roads@example.com']);
 assert.equal(mock.calls[2].data.replyTo, env.CAMPAIGN_EMAIL);
 assert.equal(mock.calls[1].data.from.email, env.MAIL_FROM);
 assert.equal((await runRequest(request(), { ...env, CONTACT_RECIPIENT_EMAIL: undefined }, mock.fetcher)).status, 503);
});

test('each required configuration value fails closed without revealing addresses', async () => {
 for (const patch of [{ EMAIL: null }, { TURNSTILE_SITE_KEY: '' }, { TURNSTILE_SECRET_KEY: '' }, { MAIL_FROM: 'bad' }, { CAMPAIGN_EMAIL: 'bad' }, { CONTACT_RECIPIENT_EMAIL: 'bad' }]) {
  const response = await handleRequest(request(), { ...env, ...patch });
  assert.equal(response.status, 503);
  assert(!(await response.text()).includes('@'));
 }
});
test('missing Cloudflare acceptance receipt does not report successful delivery', async () => {
 const mock = provider({ missingReceipt: true });
 assert.equal((await runRequest(request(), env, mock.fetcher)).status, 502);
 assert.equal(mock.calls.length, 2);
});
test('the client-approved campaign email is visible as a mailto link without exposing runtime routing in the form script', async () => {
 const { readFile } = await import('node:fs/promises');
 const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
 assert(html.includes('href="mailto:bc4supervisor@gmail.com">bc4supervisor@gmail.com</a>'));
 const script = await readFile(new URL('../contact.js', import.meta.url), 'utf8');
 assert(!script.includes('@gmail.com'));
});
