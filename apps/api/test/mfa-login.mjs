/**
 * The code at the door.
 *
 * A desk account with a second factor does not get a session from its password:
 * the password buys a challenge, and only the code behind it (six digits or one
 * recovery code) buys the session. Five wrong codes close the challenge, and the
 * password alone never sets a cookie.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { codeAt } from '../src/lib/totp.ts';

const env = (() => { try { return readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { return ''; } })();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 240)}`); process.exitCode = 1; }
};

async function call(path, method = 'GET', body, cookie) {
  const headers = { 'content-type': 'application/json', origin: ORIGIN, 'x-csrf-token': 'test-csrf' };
  if (cookie) headers.cookie = `sahl_session=${cookie}; sahl_csrf=test-csrf`;
  const response = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const setCookie = response.headers.getSetCookie?.() ?? [];
  let json = null;
  try { json = await response.json(); } catch { /* empty */ }
  return { status: response.status, json, code: json?.error?.code ?? null, setCookie };
}

const email = `mfa-login-${randomBytes(3).toString('hex')}@example.invalid`;
const password = 'Tanda!2026desk';
const desk = await prisma.user.create({
  data: {
    email,
    fullName: 'هالة منصور',
    phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`,
    passwordHash: '$2b$10$invalidplaceholderhashinvalidplaceholderhashinvalidpla',
    role: 'ADMIN',
    status: 'ACTIVE',
    emailVerifiedAt: new Date(),
  },
  select: { id: true },
});

/* A real password hash, made the way the API makes it (scrypt, per-user salt). */
const { hashPassword } = await import('../src/lib/password.ts');
await prisma.user.update({ where: { id: desk.id }, data: { passwordHash: await hashPassword(password) } });

await prisma.$executeRawUnsafe("DELETE FROM rate_limit_counters WHERE key LIKE 'login:%' OR key LIKE 'mfa-challenge:%'");

let secret = '';
async function enrol() {
  const setup = await fetch(`${BASE}/auth/mfa/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-csrf-token': 'test-csrf', cookie: `sahl_session=${sessionToken}; sahl_csrf=test-csrf` },
  }).then((r) => r.json());
  secret = setup?.data?.secret ?? '';
  await fetch(`${BASE}/auth/mfa/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-csrf-token': 'test-csrf', cookie: `sahl_session=${sessionToken}; sahl_csrf=test-csrf` },
    body: JSON.stringify({ code: codeAt(secret) }),
  });
}

/* A session minted straight in the database, only to enrol the factor. */
const sessionToken = randomBytes(32).toString('base64url');
await prisma.userSession.create({
  data: { userId: desk.id, tokenHash: createHash('sha256').update(sessionToken).digest('hex'), expiresAt: new Date(Date.now() + 3600_000) },
});

try {
  await enrol();
  check('the account carries a second factor before any sign-in', Boolean(secret) && (await prisma.user.findUnique({ where: { id: desk.id }, select: { mfaEnabledAt: true } })).mfaEnabledAt !== null);

  /* ---- the password alone opens nothing ---- */
  const first = await call('/auth/login', 'POST', { email, password });
  check('the right password answers with a challenge, not a session', first.status === 200 && first.json?.data?.mfaRequired === true && typeof first.json?.data?.challengeId === 'string', JSON.stringify(first.json).slice(0, 200));
  check('and sets no session cookie', first.setCookie.every((value) => !value.startsWith('sahl_session=')), first.setCookie.join(' | ').slice(0, 120));
  const sessionsAfterPassword = await prisma.userSession.count({ where: { userId: desk.id } });
  check('no new session row was written', sessionsAfterPassword === 1);

  /* ---- a wrong code is refused, the right one signs in ---- */
  const challengeId = first.json.data.challengeId;
  const wrong = await call('/auth/mfa/challenge', 'POST', { challengeId, code: codeAt(secret, Date.now() + 300_000) });
  check('a wrong code is refused', wrong.status === 401 && wrong.code === 'MFA_CODE_INVALID', `${wrong.status} ${wrong.code}`);

  await prisma.user.update({ where: { id: desk.id }, data: { mfaLastStep: null } });
  const right = await call('/auth/mfa/challenge', 'POST', { challengeId, code: codeAt(secret, Date.now() + 30_000) });
  check('the right code opens the session', right.status === 200 && Boolean(right.json?.data?.user?.id), `${right.status} ${JSON.stringify(right.json).slice(0, 160)}`);
  check('and the cookie is set', right.setCookie.some((value) => value.startsWith('sahl_session=')), right.setCookie.join(' | ').slice(0, 120));

  const spent = await call('/auth/mfa/challenge', 'POST', { challengeId, code: codeAt(secret, Date.now() + 30_000) });
  check('the challenge cannot be answered twice', spent.status === 401, `${spent.status} ${spent.code}`);

  /* ---- five wrong codes close it ---- */
  const second = await call('/auth/login', 'POST', { email, password });
  const secondId = second.json?.data?.challengeId;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await call('/auth/mfa/challenge', 'POST', { challengeId: secondId, code: '000000' });
  }
  await prisma.user.update({ where: { id: desk.id }, data: { mfaLastStep: null } });
  const afterFive = await call('/auth/mfa/challenge', 'POST', { challengeId: secondId, code: codeAt(secret, Date.now() + 30_000) });
  check('five wrong codes close the challenge', afterFive.status === 429 || afterFive.status === 401, `${afterFive.status} ${afterFive.code}`);

  /* ---- a recovery code also opens the door, once ---- */
  const recoveryCodes = (await prisma.user.findUnique({ where: { id: desk.id }, select: { mfaRecoveryCodes: true } })).mfaRecoveryCodes;
  check('the account still holds ten recovery hashes', recoveryCodes.length === 10);

  const third = await call('/auth/login', 'POST', { email, password });
  /* Mint one recovery code by hand, hashed the way the service stores them. */
  const plain = 'ABCDE12345';
  await prisma.user.update({
    where: { id: desk.id },
    data: { mfaRecoveryCodes: [createHash('sha256').update(plain).digest('hex'), ...recoveryCodes] },
  });
  const withRecovery = await call('/auth/mfa/challenge', 'POST', { challengeId: third.json.data.challengeId, code: plain });
  check('a recovery code opens the session when the phone is gone', withRecovery.status === 200, `${withRecovery.status} ${JSON.stringify(withRecovery.json).slice(0, 160)}`);

  const fourth = await call('/auth/login', 'POST', { email, password });
  const again = await call('/auth/mfa/challenge', 'POST', { challengeId: fourth.json.data.challengeId, code: plain });
  check('the same recovery code does not work twice', again.status === 401, `${again.status} ${again.code}`);

  /* ---- an account with no factor still signs in with its password ---- */
  await prisma.user.update({ where: { id: desk.id }, data: { mfaSecret: null, mfaEnabledAt: null, mfaRecoveryCodes: [], mfaLastStep: null } });
  const plainLogin = await call('/auth/login', 'POST', { email, password });
  check('with no factor, the password alone signs in', plainLogin.status === 200 && Boolean(plainLogin.json?.data?.csrfToken), `${plainLogin.status} ${JSON.stringify(plainLogin.json).slice(0, 140)}`);
} finally {
  /* Everything that points at the account goes first, or the row stays behind
     and the next run finds an extra admin in the database. */
  await prisma.userSession.deleteMany({ where: { userId: desk.id } });
  await prisma.mfaChallenge.deleteMany({ where: { userId: desk.id } });
  await prisma.mfaRecoveryRequest.deleteMany({ where: { userId: desk.id } });
  await prisma.notification.deleteMany({ where: { userId: desk.id } });
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: desk.id }, { entityId: desk.id }] } });
  await prisma.user.delete({ where: { id: desk.id } }).catch(() => undefined);
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed`);
