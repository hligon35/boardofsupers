export const SITE_ORIGIN = 'https://bcharles4supervisor.com';
// Private recipient and Reply-To mailboxes must come from Cloudflare runtime settings.
export const CONTACT_RECIPIENT_EMAIL = '';
export const CAMPAIGN_EMAIL = '';

export function canonicalRedirect(request) {
  const url = new URL(request.url);
  const site = new URL(SITE_ORIGIN);
  // Leave API writes and Access/session routes on their original origin.
  if (!['GET', 'HEAD'].includes(request.method) || url.pathname.startsWith('/api/') || url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return null;
  if (![site.hostname, `www.${site.hostname}`].includes(url.hostname)) return null;
  if (url.protocol === 'https:' && url.hostname === site.hostname && url.pathname !== '/index.html') return null;
  const target = new URL(url.pathname === '/index.html' ? '/' : url.pathname, SITE_ORIGIN);
  target.search = url.search;
  return new Response(null, { status: 308, headers: { Location: target.toString() } });
}

export const MAIL_FROM = 'campaign@bcharles4supervisor.com';
