export async function digest(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');
}
function unavailable() {
  return Response.json({ error: 'The form is temporarily unavailable. Please try again later.' }, { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Retry-After': '60' } });
}
export function limited(seconds) {
  return Response.json({ error: 'Too many requests. Please wait before sending another request.', retryAfter: seconds }, {
    status: 429, headers: { 'Retry-After': String(seconds), 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}
export async function limitIp(request, env) {
  try {
    // CF-Connecting-IP is supplied by Cloudflare. Never trust client-supplied X-Forwarded-For.
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip || !env.CONTACT_LIMIT?.limit) return unavailable();
    const key = await digest(`campaign-contact:${ip}`);
    return (await env.CONTACT_LIMIT.limit({ key })).success ? null : limited(60);
  } catch { return unavailable(); }
}
export async function limitDelivery(email, env, now = Date.now()) {
  try {
    const key = await digest(email.toLowerCase());
    if (!env.RECIPIENT_LIMIT?.limit || !(await env.RECIPIENT_LIMIT.limit({ key })).success) return limited(60);
    const day = new Date(now).toISOString().slice(0, 10);
    const tomorrow = Date.parse(`${day}T00:00:00Z`) + 86400000;
    const retry = Math.max(1, Math.ceil((tomorrow - now) / 1000));
    await env.CAMPAIGN_DB.prepare('DELETE FROM contact_quotas WHERE expires_at <= ?').bind(now).run();
    // Atomic conditional increments enforce these budgets across all Cloudflare locations.
    // Reserve conservatively before sending; failed sends still consume their reservation.
    for (const [bucket, cap] of [[`recipient:${day}:${key}`, 3], [`campaign:${day}`, 450]]) {
      const accepted = await env.CAMPAIGN_DB.prepare(`INSERT INTO contact_quotas (key, used, expires_at) VALUES (?, 1, ?)
        ON CONFLICT(key) DO UPDATE SET used = used + 1 WHERE used < ? RETURNING used`).bind(bucket, tomorrow, cap).first();
      if (!accepted) return limited(retry);
    }
    return null;
  } catch { return unavailable(); }
}
