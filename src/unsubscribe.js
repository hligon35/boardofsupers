import { digest } from './contact-protection.js';
import { SITE_ORIGIN } from './site-config.js';
import { escapeHtml } from './campaign-email.js';
const validToken = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
export async function createUnsubscribe(db, email) {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
  await db.prepare('INSERT INTO unsubscribe_tokens (token_hash, email, created_at) VALUES (?, ?, ?)').bind(await digest(token), email.toLowerCase(), new Date().toISOString()).run();
  return { unsubscribeUrl: `${SITE_ORIGIN}/unsubscribe?token=${token}`, oneClickUrl: `${SITE_ORIGIN}/api/unsubscribe?token=${token}` };
}
function page(title, message, token = '', status = 200) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} | Dr. Bridget Charles</title></head><body style="margin:0;background:#fff;color:#102b41;font:16px/1.7 Arial,sans-serif"><main style="max-width:560px;margin:60px auto;padding:24px;border-top:4px solid #d5ac60"><p>Dr. Bridget Charles Campaign</p><h1>${title}</h1><p>${message}</p>${token ? `<form action="/api/unsubscribe" method="post"><input type="hidden" name="token" value="${escapeHtml(token)}"><button style="background:#102b41;color:white;padding:14px 22px;border:0;font:inherit" type="submit">Unsubscribe from campaign updates</button></form>` : ''}<p><a href="/">Return to campaign website</a></p></main></body></html>`, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  } });
}
export async function unsubscribe(request, env) {
  const url = new URL(request.url);
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, POST', 'Cache-Control': 'no-store' } });
  let token = url.searchParams.get('token');
  try {
    if (request.method === 'POST') {
      if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return page('Unable to unsubscribe', 'Please use the link in your campaign email.', '', 415);
      // Bound reads also protect the unauthenticated one-click endpoint.
      const reader = request.body?.getReader(); let body = ''; let bytes = 0;
      if (reader) for (;;) {
        const part = await reader.read(); if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 1024) { await reader.cancel(); return page('Unable to unsubscribe', 'The request is too large.', '', 413); }
        body += new TextDecoder().decode(part.value);
      }
      const fields = new URLSearchParams(body);
      if (token) {
        if (fields.get('List-Unsubscribe') !== 'One-Click') return page('Unable to unsubscribe', 'Please use the link in your campaign email.', '', 400);
      } else token = fields.get('token');
    }
    if (!validToken(token)) return page('Unable to unsubscribe', 'Please use the complete unsubscribe link in your campaign email.', '', 400);
    if (!env.CAMPAIGN_DB) throw new Error('storage');
    const record = await env.CAMPAIGN_DB.prepare('SELECT email FROM unsubscribe_tokens WHERE token_hash = ?').bind(await digest(token)).first();
    if (!record) return page('Unable to unsubscribe', 'This link is not valid. Please use the link in your campaign email.', '', 400);
    if (request.method !== 'POST') {
      const response = page('Unsubscribe from campaign updates', 'Choose the button below to stop campaign updates. This does not prevent replies to requests you send to the campaign.', token);
      return request.method === 'HEAD' ? new Response(null, { headers: response.headers }) : response;
    }
    await env.CAMPAIGN_DB.prepare('UPDATE subscribers SET unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE email = ?').bind(new Date().toISOString(), record.email).run();
    return page('You’re unsubscribed', 'You will no longer receive campaign updates. You can still contact the campaign and receive a reply to a new request.');
  } catch {
    return page('Please try again', 'We could not save your preference. Please retry this link later or reply to your campaign email for help.', '', 503);
  }
}
