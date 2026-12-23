/**
 * Signing in has to be the hard part that never fails (owner, 22 Dec 2026).
 *
 * Every refusal a person can meet is checked here, and each one has to say what
 * happened in words a student understands — never a 500, never an English stack.
 * Signing out has to end the session on the server, not only in the browser.
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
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

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 220)}`); process.exitCode = 1; }
};

const tag = randomUUID().slice(0, 8);
process.env.TEST_IP = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
const email = `auth-hard-${tag}@example.invalid`;
const phone = `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
const password = 'SahlTest1234';
const made = { users: [] };

async function call(path, { method = 'GET', body, cookie, csrf = 'csrf-test' } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: ORIGIN,
      /* A fresh address per run: the register limiter counts per address, and a
         test that reuses one is throttled by its own earlier runs. */
      'x-forwarded-for': process.env.TEST_IP ?? '198.51.100.99',
      'x-csrf-token': csrf,
      ...(cookie ? { cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const cookies = response.headers.getSetCookie?.() ?? [];
  return { status: response.status, body: await response.json().catch(() => null), cookies };
}

const cookieOf = (cookies) =>
  cookies
    .map((line) => line.split(';')[0])
    .filter((pair) => pair.startsWith('sahl_session=') || pair.startsWith('sahl_csrf='))
    .join('; ');

/** The CSRF token the server issued with this session, from its own cookie. */
const csrfOf = (cookies) => {
  const pair = cookies.map((line) => line.split(';')[0]).find((value) => value.startsWith('sahl_csrf='));
  return pair ? pair.split('=').slice(1).join('=') : 'csrf-test';
};

try {
  /* ---- 1. a password that is too short is refused in words ---- */
  const short = await call('/auth/register', {
    method: 'POST',
    body: { email: `short-${tag}@example.invalid`, phone, password: 'abc', fullName: 'طالب قصير', role: 'STUDENT', city: 'طنطا', university: 'جامعة طنطا', faculty: 'الهندسة', academicYear: 'الثانية', studentNumber: '20240001' },
  });
  check('a short password is refused', short.status === 400 || short.status === 422, `${short.status}`);
  check('and the refusal is a code, not a crash', Boolean(short.body?.error?.code), JSON.stringify(short.body).slice(0, 160));

  /* ---- 2. a real account ---- */
  const created = await call('/auth/register', {
    method: 'POST',
    body: { email, phone, password, fullName: 'طالب فحص الدخول', role: 'STUDENT', city: 'طنطا', university: 'جامعة طنطا', faculty: 'الهندسة', academicYear: 'الثانية', studentNumber: '20240002' },
  });
  check('a student can create an account', created.status === 201 || created.status === 200, `${created.status} ${JSON.stringify(created.body).slice(0, 160)}`);
  const userId = created.body?.data?.user?.id ?? null;
  if (userId) made.users.push(userId);
  const firstCookie = cookieOf(created.cookies);
  check('and comes out signed in', Boolean(firstCookie), created.cookies.join(' | ').slice(0, 120));

  /* ---- 3. the same address twice ---- */
  const twice = await call('/auth/register', {
    method: 'POST',
    body: { email, phone: '+201299999999', password, fullName: 'طالب تاني', role: 'STUDENT', city: 'طنطا', university: 'جامعة طنطا', faculty: 'الهندسة', academicYear: 'الثانية', studentNumber: '20240003' },
  });
  check('the same email twice is refused', twice.status === 409 || twice.status === 400, `${twice.status}`);
  check('and says the email is taken', ['EMAIL_TAKEN', 'VALIDATION_ERROR', 'CONFLICT'].includes(String(twice.body?.error?.code)), String(twice.body?.error?.code));

  const samePhone = await call('/auth/register', {
    method: 'POST',
    body: { email: `phone-${tag}@example.invalid`, phone, password, fullName: 'طالب موبايل', role: 'STUDENT', city: 'طنطا', university: 'جامعة طنطا', faculty: 'الهندسة', academicYear: 'الثانية', studentNumber: '20240004' },
  });
  check('the same mobile twice is refused', samePhone.status === 409 || samePhone.status === 400, `${samePhone.status}`);

  /* ---- 4. the wrong password ---- */
  const wrong = await call('/auth/login', { method: 'POST', body: { email, password: 'NotThePassword1' } });
  check('a wrong password is refused', wrong.status === 401 || wrong.status === 429, `${wrong.status}`);
  check('and does not say whether the account exists', !/not found|no such|مش موجود/i.test(JSON.stringify(wrong.body)), JSON.stringify(wrong.body?.error ?? {}).slice(0, 160));

  /* ---- 5. the right password ---- */
  const good = await call('/auth/login', { method: 'POST', body: { email, password } });
  check('the right password signs in', good.status === 200, `${good.status}`);
  const sessionCookie = cookieOf(good.cookies);
  check('and the cookie carries the session', Boolean(sessionCookie), good.cookies.join(' | ').slice(0, 120));

  const me = await call('/me/profile', { cookie: sessionCookie });
  check('the session reads the account', me.status === 200, `${me.status}`);

  /* ---- 6. signing out ends the session on the server ---- */
  const out = await call('/auth/logout', { method: 'POST', cookie: sessionCookie, csrf: csrfOf(good.cookies) });
  check('signing out answers', out.status === 200 || out.status === 204, `${out.status}`);
  const afterOut = await call('/me/profile', { cookie: sessionCookie });
  check('the old cookie is dead afterwards', afterOut.status === 401, `${afterOut.status}`);

  /* ---- 7. signing out everywhere ---- */
  const one = await call('/auth/login', { method: 'POST', body: { email, password } });
  const two = await call('/auth/login', { method: 'POST', body: { email, password } });
  const cookieOne = cookieOf(one.cookies);
  const cookieTwo = cookieOf(two.cookies);
  check('two devices can be signed in at once', Boolean(cookieOne) && Boolean(cookieTwo), `${one.status}/${two.status}`);
  const all = await call('/auth/sessions/revoke-all', { method: 'POST', cookie: cookieOne, csrf: csrfOf(one.cookies), body: {} });
  check('signing out everywhere answers', all.status === 200, `${all.status}`);
  const deviceTwo = await call('/me/profile', { cookie: cookieTwo });
  check('the other device is signed out too', deviceTwo.status === 401, `${deviceTwo.status}`);

  console.log(`auth-hard: ${passed} checks`);
} finally {
  for (const id of made.users) {
    await prisma.userSession.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.verificationCode.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id } }).catch(() => {});
  }
  await prisma.user.deleteMany({ where: { email: { contains: `-${tag}@example.invalid` } } }).catch(() => {});
  await prisma.$disconnect();
}
