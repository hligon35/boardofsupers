const keyCache = new Map();
export function accessLoginUrl(requestUrl, config) {
  const redirect = new URL('/admin/analytics', requestUrl);
  const login = new URL(`/cdn-cgi/access/login/${redirect.hostname}`, `https://${config.team}`);
  login.search = new URLSearchParams({ kid: config.audience, redirect_url: redirect.pathname }).toString();
  return login.toString();
}
export function accessConfig(env) {
  const team = (env.CF_ACCESS_TEAM_DOMAIN || '').trim().replace(/^https:\/\//, '').replace(/\/$/, '');
  const audience = (env.CF_ACCESS_AUD || '').trim();
  const emails = (env.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  return /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) && audience && emails.length ? { team, audience, emails } : null;
}
function decode(value) {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
export async function authenticateAdmin(request, env, fetcher = fetch) {
  const config = accessConfig(env);
  if (!config) return null;
  const cookie = request.headers.get('Cookie')?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
  const token = request.headers.get('Cf-Access-Jwt-Assertion') || cookie;
  if (!token || token.length > 16000) return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(new TextDecoder().decode(decode(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(decode(parts[1])));
    const now = Date.now() / 1000;
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' ||
        claims.iss !== `https://${config.team}` || typeof claims.exp !== 'number' || claims.exp <= now ||
        (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf > now + 30)) ||
        (claims.iat !== undefined && (typeof claims.iat !== 'number' || claims.iat > now + 30)) ||
        !(Array.isArray(claims.aud) ? claims.aud : [claims.aud]).includes(config.audience) ||
        typeof claims.email !== 'string' || !config.emails.includes(claims.email.toLowerCase())) return null;
    let cached = keyCache.get(config.team);
    if (!cached || cached.expires <= Date.now()) {
      const response = await fetcher(`https://${config.team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return null;
      const body = await response.json();
      if (!Array.isArray(body.keys)) return null;
      cached = { keys: body.keys, expires: Date.now() + 300000 };
      if (keyCache.size > 10) keyCache.clear();
      keyCache.set(config.team, cached);
    }
    const jwk = cached.keys.find(key => key.kid === header.kid && key.kty === 'RSA');
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))) return null;
    return { email: claims.email.toLowerCase() };
  } catch { return null; }
}
