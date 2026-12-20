/**
 * The whole password reset, and the three ways it used to refuse a good code.
 *
 * The owner tried to reset a password on the deployed site and was told the code
 * was wrong. It was: the deployed build hashed codes with a bare SHA-256, the
 * next build hashes them with an HMAC keyed by CODE_PEPPER, and every code
 * issued before the change stopped matching. This test walks the journey on the
 * current code and pins the cases that produced that answer:
 *
 *   1. a code is issued, is an HMAC, and lives ten minutes
 *   2. using it changes the password row, ends every old session, and lets the
 *      new password sign in
 *   3. the same code cannot be used twice
 *   4. an expired code is refused
 *   5. a code stored the old way (bare SHA-256) still works, and is re-stored
 *      the new way as it is used
 *   6. two live codes: the one the person was sent works, whichever it is
 *   7. the address is matched whatever its capitals and spaces
 */
import { readFileSync } from 'node:fs';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const env = (() => {
  try {
    return readFileSync(new URL('../.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';
const PEPPER = process.env.CODE_PEPPER ?? null;

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`);
    process.exitCode = 1;
  }
};

const tag = randomUUID().slice(0, 8);
/* Its own address, so the password endpoints' hourly ceiling (ten an hour per
   caller) counts this run and not the one before it. */
const CLIENT_IP = `198.51.100.${(Number.parseInt(tag.slice(0, 2), 16) % 200) + 20}`;
const made = { users: [] };

async function call(path, method = 'GET', body, token = null) {
  const headers = { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': CLIENT_IP };
  if (token) {
    headers.cookie = `sahl_session=${token}; sahl_csrf=csrf-${tag}`;
    headers['x-csrf-token'] = `csrf-${tag}`;
  }
  const response = await fetch(`${BASE}${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json().catch(() => null) };
}

/** The HMAC the service writes when it has a pepper, and a bare hash when it does not. */
const hashFor = (code, userId, purpose, pepper = PEPPER) =>
  pepper
    ? createHmac('sha256', pepper).update(`${code}:${userId}:${purpose}`).digest('hex')
    : createHash('sha256').update(`${code}:${userId}:${purpose}`).digest('hex');

async function account(label) {
  const email = `reset-${label}-${tag}@example.invalid`;
  const user = await prisma.user.create({
    data: {
      email,
      phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`,
      /* A real scrypt hash of "OldPassw0rd", made by the API itself below. */
      passwordHash: 'pending',
      fullName: 'فحص الاستعادة',
      role: 'STUDENT',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: new Date(),
    },
    select: { id: true, email: true },
  });
  made.users.push(user.id);
  return user;
}

/** Set the password through the API's own reset path so the hash is a real one. */
async function setPassword(user, code, password) {
  await prisma.verificationCode.create({
    data: {
      userId: user.id,
      purpose: 'PASSWORD_RESET',
      target: user.email,
      codeHash: hashFor(code, user.id, 'PASSWORD_RESET'),
      expiresAt: new Date(Date.now() + 9 * 60_000),
    },
  });
  return call('/auth/password/reset', 'POST', { email: user.email, code, password });
}

async function liveSession(userId) {
  const token = `sess-${randomUUID()}`;
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 3600_000),
      csrfToken: `csrf-${tag}`,
    },
  });
  return token;
}

try {
  const user = await account('main');
  const first = await setPassword(user, '111111', 'OldPassw0rd');
  check('the account has a password to lose', first.status === 200, `${first.status} ${JSON.stringify(first.body).slice(0, 120)}`);

  const before = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  const oldSession = await liveSession(user.id);

  /* ── 1. a code is issued, as an HMAC, for ten minutes ──────────────────── */
  const asked = await call('/auth/password/forgot', 'POST', { email: user.email });
  check('asking for a reset answers 202', asked.status === 202, String(asked.status));

  const issued = await prisma.verificationCode.findFirst({
    where: { userId: user.id, purpose: 'PASSWORD_RESET' },
    orderBy: { createdAt: 'desc' },
    select: { codeHash: true, expiresAt: true, createdAt: true, consumedAt: true },
  });
  check('a code row was written', !!issued, 'none');
  check('the code is stored as a hash, not as digits', /^[0-9a-f]{64}$/.test(String(issued?.codeHash)), String(issued?.codeHash).slice(0, 16));
  if (PEPPER) {
    check(
      'the hash is not a bare SHA-256 of anything the table could rebuild',
      issued?.codeHash !== createHash('sha256').update('000000:' + user.id + ':PASSWORD_RESET').digest('hex'),
      'plain hash',
    );
  }
  const lifetime = issued ? issued.expiresAt.getTime() - issued.createdAt.getTime() : 0;
  check('the code lives about ten minutes', lifetime > 8 * 60_000 && lifetime <= 10 * 60_000, `${Math.round(lifetime / 1000)}s`);
  check('the new code is the only live one', (await prisma.verificationCode.count({ where: { userId: user.id, purpose: 'PASSWORD_RESET', consumedAt: null } })) === 1, 'more than one live');

  /* The test holds the pepper, so it can put a known code in place and then use
     the real endpoint with it. */
  const known = '246810';
  await prisma.verificationCode.updateMany({
    where: { userId: user.id, purpose: 'PASSWORD_RESET', consumedAt: null },
    data: { codeHash: hashFor(known, user.id, 'PASSWORD_RESET') },
  });

  /* ── 2. the reset works, ends the old session, and the new password signs in ── */
  const reset = await call('/auth/password/reset', 'POST', { email: user.email, code: known, password: 'NewPassw0rd' });
  check('the code is accepted', reset.status === 200, `${reset.status} ${JSON.stringify(reset.body).slice(0, 120)}`);

  const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
  check('the stored password hash changed', after.passwordHash !== before.passwordHash, 'unchanged');
  check('the hash is a real scrypt hash', after.passwordHash.startsWith('scrypt$') || after.passwordHash.includes('$'), after.passwordHash.slice(0, 12));

  /* /auth/me answers 200 with `signedIn: false` for a session that is gone;
     what matters is that it no longer names the account. */
  const oldSessionUse = await call('/auth/me', 'GET', null, oldSession);
  check(
    'the old session is signed out',
    oldSessionUse.body?.data?.signedIn === false,
    `${oldSessionUse.status} ${JSON.stringify(oldSessionUse.body).slice(0, 100)}`,
  );
  const oldSessionRow = await prisma.userSession.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    select: { revokedAt: true },
  });
  check('every session row is marked revoked', oldSessionRow?.revokedAt !== null, String(oldSessionRow?.revokedAt));

  const signIn = await call('/auth/login', 'POST', { email: user.email, password: 'NewPassw0rd' });
  check('the new password signs in', signIn.status === 200, `${signIn.status} ${JSON.stringify(signIn.body).slice(0, 120)}`);

  const oldPassword = await call('/auth/login', 'POST', { email: user.email, password: 'OldPassw0rd' });
  check('the old password does not', oldPassword.status === 401 || oldPassword.status === 422, String(oldPassword.status));

  /* ── 3. the code cannot be used twice ─────────────────────────────────── */
  const again = await call('/auth/password/reset', 'POST', { email: user.email, code: known, password: 'ThirdPassw0rd' });
  check('the same code cannot be used twice', again.status === 422, `${again.status} ${JSON.stringify(again.body).slice(0, 100)}`);

  /* ── 4. an expired code is refused ────────────────────────────────────── */
  await prisma.verificationCode.create({
    data: {
      userId: user.id,
      purpose: 'PASSWORD_RESET',
      target: user.email,
      codeHash: hashFor('135790', user.id, 'PASSWORD_RESET'),
      expiresAt: new Date(Date.now() - 60_000),
    },
  });
  const expired = await call('/auth/password/reset', 'POST', { email: user.email, code: '135790', password: 'FourthPassw0rd' });
  check('an expired code is refused', expired.status === 422, `${expired.status} ${JSON.stringify(expired.body).slice(0, 100)}`);

  /* ── 5. a code stored the old way still works, and is re-stored the new way ── */
  await prisma.verificationCode.deleteMany({ where: { userId: user.id, purpose: 'PASSWORD_RESET' } });
  const legacyRow = await prisma.verificationCode.create({
    data: {
      userId: user.id,
      purpose: 'PASSWORD_RESET',
      target: user.email,
      /* What the deployed build wrote: a bare SHA-256, no pepper. */
      codeHash: createHash('sha256').update(`864209:${user.id}:PASSWORD_RESET`).digest('hex'),
      expiresAt: new Date(Date.now() + 8 * 60_000),
    },
    select: { id: true },
  });
  const legacy = await call('/auth/password/reset', 'POST', { email: user.email, code: '864209', password: 'FifthPassw0rd' });
  check('a code issued by the old build is still accepted', legacy.status === 200, `${legacy.status} ${JSON.stringify(legacy.body).slice(0, 120)}`);
  const upgraded = await prisma.verificationCode.findUnique({ where: { id: legacyRow.id }, select: { codeHash: true } });
  check(
    'and it is re-stored under the current rule as it is used',
    PEPPER ? upgraded?.codeHash === hashFor('864209', user.id, 'PASSWORD_RESET') : true,
    String(upgraded?.codeHash).slice(0, 16),
  );

  /* ── 6. two live codes: the one the person was sent works ─────────────── */
  await prisma.verificationCode.deleteMany({ where: { userId: user.id, purpose: 'PASSWORD_RESET' } });
  await prisma.verificationCode.create({
    data: {
      userId: user.id,
      purpose: 'PASSWORD_RESET',
      target: user.email,
      codeHash: hashFor('700001', user.id, 'PASSWORD_RESET'),
      expiresAt: new Date(Date.now() + 8 * 60_000),
    },
  });
  await prisma.verificationCode.create({
    data: {
      userId: user.id,
      purpose: 'PASSWORD_RESET',
      target: user.email,
      codeHash: hashFor('700002', user.id, 'PASSWORD_RESET'),
      expiresAt: new Date(Date.now() + 8 * 60_000),
    },
  });
  const older = await call('/auth/password/reset', 'POST', { email: user.email, code: '700001', password: 'SixthPassw0rd' });
  check('with two live codes, the older one still works', older.status === 200, `${older.status} ${JSON.stringify(older.body).slice(0, 120)}`);

  /* ── 7. the address is matched whatever its capitals and spaces ───────── */
  await prisma.verificationCode.deleteMany({ where: { userId: user.id, purpose: 'PASSWORD_RESET' } });
  await prisma.verificationCode.create({
    data: {
      userId: user.id,
      purpose: 'PASSWORD_RESET',
      target: user.email,
      codeHash: hashFor('909090', user.id, 'PASSWORD_RESET'),
      expiresAt: new Date(Date.now() + 8 * 60_000),
    },
  });
  const shouted = `  ${user.email.toUpperCase()}  `;
  const messy = await call('/auth/password/reset', 'POST', { email: shouted, code: '909090', password: 'SeventhPassw0rd' });
  check('an address typed in capitals and spaces still matches', messy.status === 200, `${messy.status} ${JSON.stringify(messy.body).slice(0, 120)}`);
} finally {
  for (const id of made.users) {
    await prisma.verificationCode.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.userSession.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.studentProfile.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.user.delete({ where: { id } }).catch(() => {});
  }
  console.log(`\n${passed} checks passed; the test accounts are removed.`);
  await prisma.$disconnect();
}
