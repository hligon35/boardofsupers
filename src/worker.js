const interests = {
  concern: 'Share a concern',
  volunteer: 'Volunteer',
  updates: 'Receive campaign updates',
};
const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
const ready = env => Boolean(env.RESEND_API_KEY && env.MAIL_FROM && env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);
const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);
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
async function sendMail(env, email, fetcher) {
  const response = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, ...email }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok || !(await response.json()).id) throw new Error('mail');
}
export async function handleRequest(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname === '/api/contact/config' && request.method === 'GET') {
    return json({ available: ready(env), siteKey: ready(env) ? env.TURNSTILE_SITE_KEY : null });
  }
  if (url.pathname !== '/api/contact') {
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
    return env.ASSETS.fetch(request);
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (request.headers.get('Origin') !== url.origin) return json({ error: 'Please submit from the campaign website.' }, 403);
  if (!ready(env)) return json({ error: 'The form is temporarily unavailable. Please email bc4supervisor@gmail.com.' }, 503);
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({ error: 'Use a JSON request.' }, 415);
  let data;
  try { data = await readBody(request); } catch { return json({ error: 'Please check your submission. The request is invalid or too large.' }, 400); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return json({ error: 'Invalid submission.' }, 400);
  if (data.website) return json({ error: 'Unable to submit this request.' }, 400);
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  const message = typeof data.message === 'string' ? data.message.trim() : '';
  const interest = Object.hasOwn(interests, data.interest) ? data.interest : null;
  if (!name || name.length > 120 || /[\r\n\x00-\x1f]/.test(name) || !validEmail(email) ||
      !interest || message.length > 5000 || (interest === 'concern' && !message) ||
      data.consent !== true || (interest === 'updates' && data.updatesConsent !== true)) {
    return json({ error: 'Enter your name, a valid email, and a selection. Concerns need a message; update requests need permission to email you.' }, 400);
  }
  if (typeof data.token !== 'string' || !data.token || data.token.length > 2048) return json({ error: 'Please complete the security check.' }, 400);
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
  const recipient = env.CAMPAIGN_EMAIL || 'bc4supervisor@gmail.com';
  try {
    await sendMail(env, {
      to: [recipient], reply_to: email,
      subject: `Campaign website: ${interests[interest]}`,
      text: `Dr. Bridget Charles campaign website\n\nName: ${name}\nEmail: ${email}\nRequest: ${interests[interest]}\nCampaign updates permission: ${data.updatesConsent === true ? 'Yes' : 'No'}\nSubmitted: ${new Date().toISOString()}\n\n${message || '(No additional message)'}\n\nThis is a website request, not an automatic mailing-list subscription.`,
    }, fetcher);
  } catch {
    console.error('Campaign notification was not confirmed by the email provider.');
    return json({ error: 'We could not confirm your submission. Please email bc4supervisor@gmail.com.' }, 502);
  }
  let autoReplySent = false;
  try {
    await sendMail(env, {
      to: [email], reply_to: recipient,
      subject: 'Thank you for contacting Dr. Bridget Charles',
      text: `Thank you for contacting the campaign for Dr. Bridget Charles, candidate for Hanover County Board of Supervisors, South Anna District.\n\nWe received your request to ${interests[interest].toLowerCase()}. ${interest === 'updates' ? 'Your request for campaign updates has been sent to the campaign team.' : 'The campaign team will review your message.'}\n\nThis is an automatic confirmation. You can reply to this email to reach the campaign at ${recipient}.\n\nDr. Bridget Charles Campaign\nEvery resident. Every voice.`,
    }, fetcher);
    autoReplySent = true;
  } catch { console.error('Campaign request accepted; automatic reply was not confirmed by the email provider.'); }
  return json({ ok: true, autoReplySent });
}
export default { fetch(request, env) { return handleRequest(request, env); } };
