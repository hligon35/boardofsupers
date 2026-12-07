import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { database } from '../test-support/database.js';
import { accessLoginUrl, accessConfig, authenticateAdmin } from '../src/admin-auth.js';
import { adminApi, csvCell, saveSubscriber } from '../src/admin-api.js';
import { renderAdminPage } from '../src/admin-page.js';
import { handleRequest } from '../src/worker.js';
const origin = 'https://campaign.example';
const env = { CF_ACCESS_TEAM_DOMAIN: 'campaign-test.cloudflareaccess.com', CF_ACCESS_AUD: 'campaign-audience', ADMIN_EMAILS: 'owner@example.com', ASSETS: { fetch: async () => new Response('public asset') } };
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
const claims = { iss: `https://${env.CF_ACCESS_TEAM_DOMAIN}`, aud: [env.CF_ACCESS_AUD], exp: Math.floor(Date.now() / 1000) + 3600, email: 'owner@example.com' };
function token(patch = {}, header = {}) {
 const encoded = [Buffer.from(JSON.stringify({ alg: 'RS256', kid: jwk.kid, ...header })).toString('base64url'), Buffer.from(JSON.stringify({ ...claims, ...patch })).toString('base64url')].join('.');
 return `${encoded}.${sign('RSA-SHA256', Buffer.from(encoded), privateKey).toString('base64url')}`;
}
const keys = async url => { assert.equal(url, `https://${env.CF_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`); return Response.json({ keys: [jwk] }); };
const request = (path, jwt = token(), options = {}) => new Request(`${origin}${path}`, { ...options, headers: { 'Cf-Access-Jwt-Assertion': jwt, ...options.headers } });
test('verified Access tokens require the right audience, issuer, signature, expiry and allowed email', async () => {
 assert.deepEqual(await authenticateAdmin(request('/'), env, keys), { email: claims.email });
 for (const patch of [{ aud: ['other'] }, { iss: 'https://foreign.example' }, { exp: 1 }, { email: 'other@example.com' }, { exp: undefined }, { nbf: Date.now() / 1000 + 900 }]) {
  assert.equal(await authenticateAdmin(request('/', token(patch)), env, keys), null);
 }
 for (const header of [{ alg: 'none' }, { kid: 'unknown' }]) assert.equal(await authenticateAdmin(request('/', token({}, header)), env, keys), null);
 const parts = token().split('.'); parts[1] = Buffer.from(JSON.stringify({ ...claims, exp: claims.exp + 100 })).toString('base64url');
 assert.equal(await authenticateAdmin(request('/', parts.join('.')), env, keys), null);
 assert.equal(await authenticateAdmin(request('/', 'malformed'), env, keys), null);
 assert.equal(await authenticateAdmin(request('/'), { ...env, ADMIN_EMAILS: '' }, keys), null);
 assert.equal(await authenticateAdmin(request('/'), { ...env, CF_ACCESS_TEAM_DOMAIN: 'attacker.example' }, keys), null);
 assert.deepEqual(await authenticateAdmin(new Request(origin, { headers: { Cookie: `CF_Authorization=${token()}` } }), env, keys), { email: claims.email });
});
test('admin HTML and API never expose data without verified identity', async () => {
 for (const path of ['/api/admin/subscribers', '/api/admin/subscribers/export', '/api/admin/analytics']) {
  const response = await handleRequest(request(path, ''), env, keys);
  assert.equal(response.status, 401); assert.match(response.headers.get('Cache-Control'), /no-store/);
 }
 for (const path of ['/admin', '/admin/analytics', '/admin/subscribers']) {
  const response = await handleRequest(request(path, ''), env, keys);
  assert.equal(response.status, 302); assert.equal(response.headers.get('Location'), '/admin/login');
 }
 const denied = await handleRequest(request('/api/admin/subscribers', token({ email: 'outsider@example.com' })), env, keys);
 assert.equal(denied.status, 401);
 const unconfigured = await handleRequest(request('/api/admin/analytics'), {}, keys);
 assert.equal(unconfigured.status, 503);
 const login = await handleRequest(request('/admin/login', ''), {}, keys);
 assert.match(await login.text(), /awaiting configuration/);
});
test('exactly two branded admin navigation pages, private caching, valid sign-out', async () => {
 const response = await handleRequest(request('/admin/subscribers'), env, keys);
 const html = await response.text();
 assert.equal(response.status, 200); assert.match(response.headers.get('Cache-Control'), /no-store/);
 assert.match(response.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
 const nav = html.match(/<nav aria-label="Admin pages">(.*?)<\/nav>/s)[1];
 assert.equal((nav.match(/<a /g) || []).length, 2);
 assert.match(nav, /Traffic Analytics/); assert.match(nav, /Subscribers/); assert.doesNotMatch(html, /B3U|AlphaZoneLabs|Newsletter builder|Site Editor|Inbox/);
 assert.match(html, /Dr. Bridget Charles/); assert.match(html, /aria-current="page"/);
 assert.equal((await handleRequest(request('/admin/analytics/'), env, keys)).status, 200);
 assert.equal((await handleRequest(request('/admin/missing'), env, keys)).status, 404);
 assert.equal((await handleRequest(request('/api/admin/subscribers', token(), { method: 'DELETE' }), env, keys)).status, 405);
 const logout = await handleRequest(request('/api/admin/logout', ''), env, keys);
 assert.match(logout.headers.get('Set-Cookie'), /Max-Age=0/); assert.equal(new URL(logout.headers.get('Location')).hostname, env.CF_ACCESS_TEAM_DOMAIN);
 const loginUrl = new URL(accessLoginUrl(origin, accessConfig(env)));
 assert.equal(loginUrl.pathname, '/cdn-cgi/access/login/campaign.example'); assert.equal(loginUrl.searchParams.get('kid'), env.CF_ACCESS_AUD); assert.equal(loginUrl.searchParams.get('redirect_url'), '/admin/analytics');
 assert.doesNotMatch(renderAdminPage('login'), /Traffic Analytics|Subscribers/);
});
test('subscriber search, literal wildcards and pagination query the real schema', async () => {
 const db = database();
 for (let i = 0; i < 60; i++) await saveSubscriber(db, { name: `Resident ${i}`, email: `resident${i}@example.com` });
 await saveSubscriber(db, { name: '100%_resident', email: 'literal@example.com' });
 const call = async path => (await adminApi(request(path), { CAMPAIGN_DB: db }, claims)).json();
 const first = await call('/api/admin/subscribers'); assert.equal(first.total, 61); assert.equal(first.subscribers.length, 25); assert.equal(first.pages, 3);
 const second = await call('/api/admin/subscribers?page=2'); assert.equal(second.subscribers.length, 25); assert(!first.subscribers.some(row => second.subscribers.some(other => other.id === row.id)));
 const clamped = await call('/api/admin/subscribers?page=999'); assert.equal(clamped.page, 3); assert.equal(clamped.subscribers.length, 11);
 const filtered = await call('/api/admin/subscribers?q=100%25_'); assert.equal(filtered.total, 1); assert.equal(filtered.subscribers[0].email, 'literal@example.com');
 assert.equal((await call('/api/admin/subscribers?q=%27%20OR%201%3D1--')).total, 0);
 db.sqlite.close();
});
test('CSV export includes all matching pages, safely quotes cells and prevents spreadsheet formulas', async () => {
 const db = database();
 for (let i = 0; i < 525; i++) await saveSubscriber(db, { name: `Resident ${i}`, email: `resident${i}@example.com` });
 await saveSubscriber(db, { name: '=HYPERLINK("https://invalid.example")', email: 'special@example.com' });
 const response = await adminApi(request('/api/admin/subscribers/export'), { CAMPAIGN_DB: db }, claims);
 assert.match(response.headers.get('Content-Type'), /text\/csv/); assert.match(response.headers.get('Cache-Control'), /private, no-store/);
 const csv = await response.text();
 assert.equal(csv.trim().split('\r\n').length, 527); assert.match(csv, /resident524@example.com/); assert.match(csv, /"'=HYPERLINK\(""https:/);
 const filtered = await adminApi(request('/api/admin/subscribers/export?q=special'), { CAMPAIGN_DB: db }, claims);
 assert.equal((await filtered.text()).trim().split('\r\n').length, 2);
 assert.equal(csvCell('A,"B"\nC'), '"A,""B""\nC"'); assert.equal(csvCell(' +formula'), '"\' +formula"');
 db.sqlite.close();
});
test('traffic counts only same-origin posts and returns real daily aggregates', async () => {
 const db = database(); const configured = { ...env, CAMPAIGN_DB: db };
 for (let i = 0; i < 3; i++) assert.equal((await handleRequest(new Request(`${origin}/api/traffic`, { method: 'POST', headers: { Origin: origin } }), configured)).status, 204);
 assert.equal((await handleRequest(new Request(`${origin}/api/traffic`, { method: 'POST', headers: { Origin: 'https://other.example' } }), configured)).status, 403);
 assert.equal((await handleRequest(new Request(`${origin}/api/traffic`), configured)).status, 405);
 db.sqlite.prepare("INSERT INTO page_views VALUES ('2020-01-01', '/', 90)").run();
 const response = await handleRequest(request('/api/admin/analytics?days=7'), configured, keys);
 const data = await response.json(); assert.equal(data.days, 7); assert.equal(data.total, 3); assert.equal(data.daily.length, 1); assert.deepEqual(data.pages, [{ path: '/', views: 3 }]);
 const columns = db.sqlite.prepare('PRAGMA table_info(page_views)').all().map(row => row.name); assert.deepEqual(columns, ['day', 'path', 'views']);
 db.sqlite.close();
});
test('missing storage and failed queries return recoverable errors', async () => {
 assert.equal((await adminApi(request('/api/admin/analytics'), {}, claims)).status, 503);
 const broken = { prepare() { throw new Error('test database failure'); } };
 assert.equal((await adminApi(request('/api/admin/subscribers'), { CAMPAIGN_DB: broken }, claims)).status, 503);
 assert.equal((await adminApi(request('/api/admin/subscribers/export'), { CAMPAIGN_DB: broken }, claims)).status, 503);
});

test('admin CSP permits the Cloudflare beacon and collector while retaining strict script restrictions', async () => {
 for (const path of ['/admin/login', '/admin/analytics', '/admin/subscribers']) {
  const response = await handleRequest(request(path), env, keys);
  assert.equal(response.status, path === '/admin/login' ? 302 : 200);
  if (response.status === 302) continue;
  const directives = Object.fromEntries(response.headers.get('Content-Security-Policy').split(';').map(value => value.trim().split(/\s+/)).filter(parts => parts[0]).map(([name, ...sources]) => [name, sources]));
  assert.deepEqual(directives['script-src'], ["'self'", 'https://static.cloudflareinsights.com']);
  assert.deepEqual(directives['connect-src'], ["'self'", 'https://cloudflareinsights.com']);
  assert.deepEqual(directives['default-src'], ["'self'"]);
  assert.deepEqual(directives['frame-ancestors'], ["'none'"]);
  assert(!directives['script-src'].some(source => /unsafe|\*/.test(source)));
 }
 // The public sign-in page receives the same policy before authentication.
 const login = await handleRequest(new Request(origin + '/admin/login'), env, keys);
 assert.equal(login.status, 200);
 assert.match(login.headers.get('Content-Security-Policy'), /script-src 'self' https:\/\/static\.cloudflareinsights\.com;/);
 assert.match(login.headers.get('Content-Security-Policy'), /connect-src 'self' https:\/\/cloudflareinsights\.com;/);
});
