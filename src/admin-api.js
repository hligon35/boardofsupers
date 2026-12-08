export const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Cookie, Cf-Access-Jwt-Assertion', 'X-Robots-Tag': 'noindex, nofollow' },
});
export function csvCell(value) {
  let text = String(value ?? '');
  // Spreadsheet programs interpret these prefixes as formulas, even inside CSV quotes.
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
export function subscriberSearch(url) {
  const query = (url.searchParams.get('q') || '').trim().slice(0, 254);
  // Escape LIKE metacharacters so searches are literal substrings.
  const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
  return { query, pattern };
}
export async function saveSubscriber(db, { name, email }) {
  await db.prepare(`INSERT INTO subscribers (email, name, subscribed_at) VALUES (?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET name = excluded.name, subscribed_at = excluded.subscribed_at, unsubscribed_at = NULL WHERE subscribers.unsubscribed_at IS NOT NULL`).bind(email.trim().toLowerCase(), name, new Date().toISOString()).run();
}
export async function adminApi(request, env, identity) {
  const url = new URL(request.url);
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'private, no-store' } });
  if (url.pathname === '/api/admin/session') return json(identity);
  if (!['/api/admin/analytics', '/api/admin/subscribers', '/api/admin/subscribers/export'].includes(url.pathname)) return json({ error: 'Not found.' }, 404);
  if (!env.CAMPAIGN_DB) return json({ error: 'Campaign reporting is not configured yet.' }, 503);
  try {
    if (url.pathname === '/api/admin/analytics') {
      const days = url.searchParams.get('days') === '7' ? 7 : 30;
      const start = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
      const [daily, pages] = await Promise.all([
        env.CAMPAIGN_DB.prepare('SELECT day, SUM(views) AS views FROM page_views WHERE day >= ? GROUP BY day ORDER BY day').bind(start).all(),
        env.CAMPAIGN_DB.prepare('SELECT path, SUM(views) AS views FROM page_views WHERE day >= ? GROUP BY path ORDER BY views DESC LIMIT 20').bind(start).all(),
      ]);
      return json({ days, start, daily: daily.results, pages: pages.results, total: daily.results.reduce((sum, row) => sum + row.views, 0) });
    }
    const { pattern } = subscriberSearch(url);
    const where = "WHERE unsubscribed_at IS NULL AND (email LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')";
    if (url.pathname.endsWith('/export')) {
      const snapshot = await env.CAMPAIGN_DB.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM subscribers').first();
      console.info(JSON.stringify({ event: 'campaign_subscribers_export', actor: identity.email, at: new Date().toISOString() }));
      let lastId = 0;
      // Keyset batches keep memory bounded while exporting the complete matching list.
      const stream = new ReadableStream({
        start(controller) {
          const encoder = new TextEncoder();
          controller.enqueue(encoder.encode('\uFEFFName,Email,Subscribed at (UTC),Consent,Source\r\n'));
        },
        async pull(controller) {
          try {
            const rows = await env.CAMPAIGN_DB.prepare(`SELECT id, name, email, subscribed_at, consent_version, source FROM subscribers ${where} AND id > ? AND id <= ? ORDER BY id LIMIT 500`).bind(pattern, pattern, lastId, snapshot.id).all();
            if (!rows.results.length) { controller.close(); return; }
            const csv = rows.results.map(row => [row.name, row.email, row.subscribed_at, row.consent_version, row.source].map(csvCell).join(',')).join('\r\n') + '\r\n';
            controller.enqueue(new TextEncoder().encode(csv));
            lastId = rows.results.at(-1).id;
          } catch { controller.error(new Error('Subscriber export failed. Please retry.')); }
        },
      });
      return new Response(stream, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="bridget-charles-subscribers-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    const page = Math.max(1, Math.min(1000000, Number.parseInt(url.searchParams.get('page'), 10) || 1));
    const count = await env.CAMPAIGN_DB.prepare(`SELECT COUNT(*) AS total FROM subscribers ${where}`).bind(pattern, pattern).first();
    const pages = Math.max(1, Math.ceil(count.total / 25));
    const currentPage = Math.min(page, pages);
    const rows = await env.CAMPAIGN_DB.prepare(`SELECT id, name, email, subscribed_at FROM subscribers ${where} ORDER BY subscribed_at DESC, id DESC LIMIT 25 OFFSET ?`).bind(pattern, pattern, (currentPage - 1) * 25).all();
    return json({ subscribers: rows.results, total: count.total, page: currentPage, pages });
  } catch {
    console.error('Campaign admin query failed.');
    return json({ error: 'The report could not load. Please try again.' }, 503);
  }
}
export async function trackPageView(request, env) {
  const url = new URL(request.url);
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (request.headers.get('Origin') !== url.origin) return json({ error: 'Invalid origin.' }, 403);
  if (!env.CAMPAIGN_DB) return new Response(null, { status: 204 });
  // This single-page site has one public page. Never store query strings, IPs, or cookies.
  try {
    await env.CAMPAIGN_DB.prepare(`INSERT INTO page_views (day, path, views) VALUES (?, '/', 1)
      ON CONFLICT(day, path) DO UPDATE SET views = views + 1`).bind(new Date().toISOString().slice(0, 10)).run();
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  } catch { return json({ error: 'Tracking unavailable.' }, 503); }
}
