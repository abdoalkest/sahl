/**
 * Ask the deployed API who it lets in.
 *
 * Every privileged endpoint is asked twice: once with no session at all, and
 * once with a student's session. The first must answer 401, the second 403.
 * Anything else — a 200 above all — is a hole, and this script exits non-zero.
 *
 *   node test/authorization-live.mjs https://sahl-ashen.vercel.app student@sahl.eg 'the-password'
 */
const BASE = process.argv[2] ?? 'https://sahl-ashen.vercel.app';
const EMAIL = process.argv[3] ?? 'student@sahl.eg';
const PASSWORD = process.argv[4] ?? process.env.SAHL_DEMO_PASSWORD;

const ENDPOINTS = [
  '/api/v1/admin/users',
  '/api/v1/admin/overview',
  '/api/v1/admin/orders',
  '/api/v1/admin/restaurants',
  '/api/v1/admin/study-spots',
  '/api/v1/admin/reports',
  '/api/v1/admin/charts',
  '/api/v1/admin/verifications',
  '/api/v1/admin/offers',
  '/api/v1/provider/dashboard',
  '/api/v1/provider/restaurant/charts',
];

async function login() {
  if (!PASSWORD) return null;
  const response = await fetch(`${BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  if (!response.ok) return null;
  const cookie = (response.headers.getSetCookie?.() ?? []).map((part) => part.split(';')[0]).join('; ');
  const body = await response.json().catch(() => ({}));
  return { cookie, csrf: body.data?.csrfToken };
}

let failures = 0;
const rows = [];
for (const path of ENDPOINTS) {
  const anon = await fetch(BASE + path);
  rows.push([path, 'anonymous', anon.status, anon.status === 401 ? 'ok' : 'FAIL']);
  if (anon.status !== 401) failures += 1;
}

const session = await login();
if (session) {
  for (const path of ENDPOINTS) {
    const response = await fetch(BASE + path, { headers: { cookie: session.cookie, 'x-csrf-token': session.csrf ?? '' } });
    rows.push([path, `as ${EMAIL}`, response.status, response.status === 403 ? 'ok' : 'FAIL']);
    if (response.status !== 403) failures += 1;
  }
} else {
  console.log('(no password given: only the anonymous pass ran)');
}

for (const [path, who, status, verdict] of rows) {
  console.log(`${String(status).padEnd(4)} ${verdict.padEnd(5)} ${path.padEnd(38)} ${who}`);
}
console.log(failures === 0 ? '\nAll privileged endpoints refused the wrong caller.' : `\n${failures} endpoint(s) answered a caller they should refuse.`);
process.exit(failures === 0 ? 0 : 1);
