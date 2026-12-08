import { limitIp, limitDelivery } from './contact-protection.js';
import { confirmationEmail } from './campaign-email.js';
import { createUnsubscribe, unsubscribe } from './unsubscribe.js';
import { accessConfig, accessLoginUrl, authenticateAdmin } from './admin-auth.js';
import { adminApi, json as adminJson, saveSubscriber, trackPageView } from './admin-api.js';
import { renderAdminPage } from './admin-page.js';
import { normalizeEmail } from '../email-validation.js';
import { SITE_ORIGIN, CAMPAIGN_EMAIL, CONTACT_RECIPIENT_EMAIL, MAIL_FROM, canonicalRedirect } from './site-config.js';

const interests = {
  concern: 'Share a concern',
  volunteer: 'Volunteer',
  updates: 'Receive campaign updates',
};
const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' },
});
const ready = env => Boolean(env.CAMPAIGN_DB && typeof env.CONTACT_LIMIT?.limit === 'function' && typeof env.RECIPIENT_LIMIT?.limit === 'function' && typeof env.EMAIL?.send === 'function' && normalizeEmail(env.MAIL_FROM || MAIL_FROM) && normalizeEmail(env.CAMPAIGN_EMAIL || CAMPAIGN_EMAIL) && env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY && normalizeEmail(env.CONTACT_RECIPIENT_EMAIL || CONTACT_RECIPIENT_EMAIL));
async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('body');
  const chunks = []; let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 20000) { await reader.cancel(); throw new Error('size'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function sendMail(env, email) {
  const result = await env.EMAIL.send({
    from: { email: normalizeEmail(env.MAIL_FROM || MAIL_FROM), name: 'Dr. Bridget Charles Campaign' },
    ...email,
  });
  if (!result?.messageId) throw new Error('mail');
}
export async function handleRequest(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  const redirect = canonicalRedirect(request);
  if (redirect) return redirect;
  if (url.pathname === '/robots.txt' && url.hostname !== new URL(SITE_ORIGIN).hostname) {
    return new Response(request.method === 'HEAD' ? null : 'User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-cache' } });
  }
  if (url.pathname === '/unsubscribe' || url.pathname === '/api/unsubscribe') return unsubscribe(request, env);
  if (url.pathname === '/api/traffic') return trackPageView(request, env);
  if (url.pathname === '/api/admin/logout') {
    const config = accessConfig(env);
    const logout = new URL('/cdn-cgi/access/logout', config ? `https://${config.team}` : url.origin);
    logout.searchParams.set('redirect_url', `${url.origin}/admin/login`);
    return new Response(null, { status: 302, headers: {
      Location: logout.toString(),
      'Set-Cookie': 'CF_Authorization=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax',
      'Cache-Control': 'private, no-store',
    } });
  }
  if (url.pathname === '/admin' || url.pathname.startsWith('/admin/') || url.pathname.startsWith('/api/admin/')) {
    const path = url.pathname.replace(/\/$/, '');
    const config = accessConfig(env);
    const configured = Boolean(config);
    const identity = await authenticateAdmin(request, env, fetcher);
    if (url.pathname.startsWith('/api/admin/')) {
      if (!identity) return adminJson({ error: configured ? 'Sign in to continue.' : 'Admin access is not configured yet.' }, configured ? 401 : 503);
      return adminApi(request, env, identity);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'private, no-store' } });
    if (path !== '/admin/login' && !identity) return new Response(null, { status: 302, headers: { Location: '/admin/login', 'Cache-Control': 'private, no-store' } });
    if (path === '/admin' || path === '/admin/login' && identity) return new Response(null, { status: 302, headers: { Location: '/admin/analytics', 'Cache-Control': 'private, no-store' } });
    const page = path === '/admin/login' ? 'login' : path === '/admin/analytics' ? 'analytics' : path === '/admin/subscribers' ? 'subscribers' : null;
    if (!page) return new Response('Not found.', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
    return new Response(request.method === 'HEAD' ? null : renderAdminPage(page, configured, config ? accessLoginUrl(request.url, config) : ''), { headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self'; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    } });
  }
  if (url.pathname === '/api/contact/config' && request.method === 'GET') {
    return json({ available: ready(env), siteKey: ready(env) ? env.TURNSTILE_SITE_KEY : null, updatesAvailable: Boolean(env.CAMPAIGN_DB) });
  }
  if (url.pathname !== '/api/contact') {
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
    const known = new Set(['/', '/index.html', '/DrBree.JPG', '/contact.js', '/email-validation.js', '/traffic.js', '/site.js', '/admin.css', '/admin.js', '/admin-favicon.svg', '/robots.txt', '/sitemap.xml']);
    if (!known.has(url.pathname)) return new Response(request.method === 'HEAD' ? null : 'Page not found.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-cache' } });
    const asset = await env.ASSETS.fetch(request);
    if (url.hostname === new URL(SITE_ORIGIN).hostname) return asset;
    const headers = new Headers(asset.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (request.headers.get('Origin') !== url.origin) return json({ error: 'Please submit from the campaign website.' }, 403);
  if (!ready(env)) return json({ error: 'The form is temporarily unavailable. Please try again later.' }, 503);
  const ipLimit = await limitIp(request, env);
  if (ipLimit) return ipLimit;
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({ error: 'Use a JSON request.' }, 415);
  let data;
  try { data = await readBody(request); } catch { return json({ error: 'Please check your submission. The request is invalid or too large.' }, 400); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return json({ error: 'Invalid submission.' }, 400);
  if (data.website) return json({ error: 'Unable to submit this request.' }, 400);
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const email = normalizeEmail(data.email);
  const message = typeof data.message === 'string' ? data.message.trim() : '';
  const interest = Object.hasOwn(interests, data.interest) ? data.interest : null;
  if (!email) return json({ error: 'Enter a valid email address, such as name@example.com.', field: 'email' }, 400);
  if (!name || name.length > 120 || /[\r\n\x00-\x1f]/.test(name) ||
      !interest || message.length > 5000 || (interest === 'concern' && !message) ||
      data.consent !== true || (interest === 'updates' && data.updatesConsent !== true)) {
    return json({ error: 'Enter your name, a valid email, and a selection. Concerns need a message; update requests need permission to email you.' }, 400);
  }
  if (typeof data.token !== 'string' || !data.token || data.token.length > 2048) return json({ error: 'Please complete the security check.' }, 400);
  if (interest === 'updates' && !env.CAMPAIGN_DB) return json({ error: 'Campaign update sign-up is temporarily unavailable. Please try again later.' }, 503);
  try {
    const verification = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: data.token }),
      signal: AbortSignal.timeout(10000),
    });
    if (!verification.ok) throw new Error('verification');
    const result = await verification.json();
    if (!result.success || result.hostname !== url.hostname || result.action !== 'contact') {
      return json({ error: 'The security check expired or failed. Please try again.' }, 400);
    }
  } catch { return json({ error: 'The security check is temporarily unavailable. Please try again.' }, 503); }
  const deliveryLimit = await limitDelivery(email, env);
  if (deliveryLimit) return deliveryLimit;
  if (interest === 'updates') {
    try { await saveSubscriber(env.CAMPAIGN_DB, { name, email }); }
    catch {
      console.error('Campaign subscriber could not be saved.');
      return json({ error: 'Your campaign update sign-up could not be saved. Please try again.' }, 503);
    }
  }
  const recipient = normalizeEmail(env.CONTACT_RECIPIENT_EMAIL || CONTACT_RECIPIENT_EMAIL);
  const campaignEmail = normalizeEmail(env.CAMPAIGN_EMAIL || CAMPAIGN_EMAIL);
  try {
    await sendMail(env, {
      to: [recipient], replyTo: email,
      subject: `Campaign website: ${interests[interest]}`,
      text: `Dr. Bridget Charles campaign website\n\nName: ${name}\nEmail: ${email}\nRequest: ${interests[interest]}\nCampaign updates permission: ${data.updatesConsent === true ? 'Yes' : 'No'}\nSubmitted: ${new Date().toISOString()}\n\n${message || '(No additional message)'}\n\n${interest === 'updates' ? 'This resident was saved to the campaign update subscriber list with explicit email permission.' : 'This request does not subscribe the resident to campaign updates.'}`,
    });
  } catch {
    console.error('Campaign notification was not confirmed by the email provider.');
    if (interest !== 'updates') return json({ error: 'We could not confirm your submission. Please try again later.' }, 502);
  }
  let autoReplySent = false;
  try {
    await sendMail(env, {
      to: [email], replyTo: campaignEmail,
      ...confirmationEmail({ interest, ...await createUnsubscribe(env.CAMPAIGN_DB, email) }),
    });
    autoReplySent = true;
  } catch { console.error('Campaign request accepted; automatic reply was not confirmed by the email provider.'); }
  return json({ ok: true, autoReplySent, ...(interest === 'updates' ? { subscribed: true } : {}) });
}
export default { fetch(request, env) { return handleRequest(request, env); } };
