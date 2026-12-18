import { safeEqual } from './_lib/crypto.js';

// Keliai, kurie niekada neturi būti pasiekiami naršyklėje (serverio kodas, schema).
const BLOCKED = [
  /^\/functions(\/|$)/, /^\/db(\/|$)/, /^\/test(\/|$)/, /^\/_lib(\/|$)/,
  /^\/scripts(\/|$)/, /^\/\.github(\/|$)/, /^\/node_modules(\/|$)/,
  /^\/\.git/, /^\/README-dev/, /^\/package(-lock)?\.json$/, /^\/cron(\/|$)/,
];

// JSON-LD struktūrizuotų duomenų blokų SHA-256 kontroliniai kodai (jokių įterptinių JS skriptų nėra).
export const INLINE_SCRIPT_HASHES = [
  "'sha256-C0LwJMrz6sK3Ry7kNFLSBr0E6ySj92vQpV61Vi28Hdw='",
  "'sha256-uxv2seIdtl4/131GASDPXWse6yTpmhwcg0ebCrAh1Cs='",
  "'sha256-dT5KWZuvQGm8N6zrF9dJ+pR/rGtIVUaPoPwC1Hgqiac='",
  "'sha256-9DOBwSAo3NrvirfktCPbTmVjj1LU9CfkA8vY0WtVsIw='",
  "'sha256-tvWhA1u+tMnBOKkexV7R9RQ0jqIgmC2TTuDmzkoKBJg='",
  "'sha256-6Td5V4ZMK9gCyi/oU5LAnE4G0nOwPlF8XCQwcrcq8m0='",
  "'sha256-41pu8LPpxi+MR3JCh4zf0KxXrUJcaTENJTYEaGldp3U='",
  "'sha256-G+K+/ffSHbXr8VtpQOkbtkOoP0UAZHFOmJCOyuwIgac='",
  "'sha256-BWaKvUgzrbVREgLo8CgN50IB8C+szpADOzFnFMHSbfk='",
  "'sha256-V9FGDCAZBSWLvcrvqRU5AiepPziOv13SrssFrAG00zM='",
  "'sha256-lBpx5S+poC9SPpeeGrWp1/FUzHHizj1uanWcXxnbc1A='",
  "'sha256-Mob9PYb1UcHKE5N3EFgMoqQyrmghoM3koYJzX54Aw44='",
  "'sha256-fXvu8iBixALY6dBgk+IISzeuA8yWBx6DH7CKQaLK0S0='",
  "'sha256-rb5Pdth1s8dgaOkru+9vHSnAn4fvVkHn7XU1/dFWLCo='",
  "'sha256-vq9zRWlPLuQ1TVh+PQuklmLonH4S60916Lxb9qWiD3g='",
  "'sha256-Xm4QlYRPg5rzY+FnuaNhlOnZnwAlCXQy16IDkTPdMvU='",
  "'sha256-W0IQ7lZYjoNqRbu+veWNwK8DdJHWEM1MFLaCjf7bytA='",
  "'sha256-34nzdBa0UXZyPKOnfneyoyvql1lOaWZb6YFs24kIzmQ='",
  "'sha256-u4E30DtfHYn5sVyY/ImR+OwtNnpZST5E91QeFQU3rGE='",
];

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  // Griežta CSP be 'unsafe-inline' skriptams ir be sekimo/slapukų analitikos.
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' " + INLINE_SCRIPT_HASHES.join(' ') + " https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "form-action 'self' https://www.paysera.com https://bank.paysera.com",
    "frame-src 'self' blob: https://challenges.cloudflare.com https://gateway-sandbox.dokobit.com https://gateway.dokobit.com https://signa.mitsoft.lt",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join('; '),
};

function isProduction(env) {
  return env.APP_ENV !== 'test';
}

function unauthorized() {
  return new Response('Testinė aplinka. Reikalingas prisijungimas.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="storno test", charset="UTF-8"', 'Cache-Control': 'no-store' },
  });
}

function checkTestAccess(request, env) {
  if (env.APP_ENV === 'production') return null;
  if (env.APP_ENV !== 'test') {
    return new Response('Testinė aplinka nesukonfigūruota.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!env.TEST_ACCESS_PASSWORD) return null;
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Basic ')) return unauthorized();
  let decoded = '';
  try {
    decoded = new TextDecoder().decode(Uint8Array.from(atob(auth.slice(6)), (c) => c.charCodeAt(0)));
  } catch {
    return unauthorized();
  }
  const password = decoded.slice(decoded.indexOf(':') + 1);
  return safeEqual(password, env.TEST_ACCESS_PASSWORD) ? null : unauthorized();
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  if (BLOCKED.some((re) => re.test(url.pathname))) {
    return new Response('Not found', { status: 404 });
  }

  if (isProduction(env) && /^\/(demo-|assets\/demo-|api\/demo\/)/.test(url.pathname)) {
    return new Response('Not found', { status: 404 });
  }

  const isSystemCallback = request.method === 'POST' && (
    url.pathname === '/api/cron/reminders' ||
    url.pathname === '/api/sign/dokobit' ||
    url.pathname === '/api/sign/signa' ||
    url.pathname === '/api/payments/paysera-webhook'
  );
  const denied = isSystemCallback ? null : checkTestAccess(request, env);
  if (denied) return denied;

  let response;
  try {
    response = await next();
  } catch (err) {
    console.error('Klaida:', err && err.stack ? err.stack : err);
    response = new Response(JSON.stringify({ error: 'Vidinė klaida' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  response = new Response(response.body, response);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
  if (url.pathname === '/api/sign/signa-return') {
    response.headers.set('X-Frame-Options', 'SAMEORIGIN');
    response.headers.set(
      'Content-Security-Policy',
      response.headers.get('Content-Security-Policy').replace("frame-ancestors 'none'", "frame-ancestors 'self'"),
    );
  }
  if (!isProduction(env)) response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (url.pathname.startsWith('/api/')) response.headers.set('Cache-Control', 'no-store');
  return response;
}
