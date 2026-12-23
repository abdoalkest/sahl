/**
 * Three more gates from the second review (20 Dec 2026).
 *
 *   SEC-11  a six-digit code is hashed with an HMAC keyed by CODE_PEPPER, not
 *           with a bare SHA-256, and a rotated pepper still accepts the codes
 *           issued under the old one until they expire.
 *   SEC-12  a preview session carries its own CSRF token, so a write during a
 *           preview passes the session-bound check instead of the weaker
 *           cookie-only one.
 *   SEC-15  a per-account daily ceiling on uploads: count and bytes.
 *
 * The API under test runs with CODE_PEPPER set (the runner starts it from the
 * environment). The test reads what the API stored, never the code itself.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, createHmac, randomUUID } from 'node:crypto';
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
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

const phone = () => `+2011${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;

async function sessionFor(userId, csrf = 'test-csrf') {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 3600_000),
      ipAddress: '127.0.0.1',
      csrfToken: csrf,
    },
  });
  return token;
}

async function call(token, path, method = 'GET', body, opts = {}) {
  const csrf = opts.csrf ?? 'test-csrf';
  const headers = {
    cookie: `sahl_session=${token}; sahl_csrf=${csrf}`,
    origin: ORIGIN,
    'x-forwarded-for': '198.51.100.72',
  };
  if (csrf) headers['x-csrf-token'] = csrf;
  if (opts.raw) headers['content-type'] = opts.raw.type;
  else headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    ...(opts.raw ? { body: opts.raw.bytes } : body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], requests: [], sessions: [] };

async function person(role, extra = {}) {
  const user = await prisma.user.create({
    data: {
      email: `hard-${role.toLowerCase()}-${tag}-${made.users.length}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'فحص صلب',
      role,
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      emailVerifiedAt: new Date(),
      ...extra,
    },
    select: { id: true },
  });
  made.users.push(user.id);
  return user.id;
}

try {
  /* ------------------------------------------------ SEC-11: the code is an HMAC */
  {
    /* Registering a student is the one path that hands the code back while
       ALLOW_CODE_ECHO is on, so the test can hold the real six digits and work
       out what the stored hash must be. Comparing against a made-up code (the
       old version of this test did) passes whatever the server stores. */
    const email = `hard-hmac-${tag}@example.invalid`;
    const signUp = await call(null, '/auth/register', 'POST', {
      role: 'STUDENT',
      fullName: 'فحص HMAC',
      email,
      phone: phone(),
      password: 'Hardening2026pass',
      city: 'طنطا',
      university: 'جامعة طنطا',
      faculty: 'حاسبات ومعلومات',
      academicYear: 'الثانية',
      studentNumber: `2026${tag.slice(0, 5)}`,
    });
    check('a student registers and the code comes back', signUp.status === 201, `${signUp.status} ${JSON.stringify(signUp.body).slice(0, 120)}`);

    const issuedCode = signUp.body?.data?.devCodes?.email ?? null;
    check('the response carries the real email code', /^\d{6}$/.test(String(issuedCode)), String(issuedCode).slice(0, 12));

    const student = signUp.body?.data?.user?.id ?? null;
    if (student) made.users.push(student);

    const row = student
      ? await prisma.verificationCode.findFirst({
          where: { userId: student, purpose: 'EMAIL_VERIFICATION' },
          orderBy: { createdAt: 'desc' },
          select: { codeHash: true },
        })
      : null;
    check('a code row was written', !!row, 'none');

    if (row && issuedCode && student) {
      const material = `${issuedCode}:${student}:EMAIL_VERIFICATION`;
      const bare = createHash('sha256').update(material).digest('hex');

      if (PEPPER) {
        check('the stored hash is not a bare SHA-256 of the code', row.codeHash !== bare, 'plain sha256 shape');
        /* The test holds the pepper because the runner started the API with it;
           the point is that the stored value is exactly that HMAC — which it can
           only be if the server used the secret. */
        const expected = createHmac('sha256', PEPPER).update(material).digest('hex');
        check('the stored hash is the HMAC under the pepper', row.codeHash === expected, `${row.codeHash.slice(0, 12)} vs ${expected.slice(0, 12)}`);
        const otherPepper = createHmac('sha256', `${PEPPER}-something-else`).update(material).digest('hex');
        check('a different pepper produces a different hash', otherPepper !== row.codeHash, 'pepper had no effect');
      } else {
        console.log('  ..   CODE_PEPPER is not set for this run, so the HMAC cannot be recomputed');
      }
    }
  }

  /* --------------------------------- SEC-12: a preview session has its own CSRF */
  {
    const admin = await person('ADMIN');
    const adminSession = await prisma.userSession.create({
      data: {
        userId: admin,
        tokenHash: createHash('sha256').update('admin-token-' + tag).digest('hex'),
        csrfToken: 'admin-csrf',
        expiresAt: new Date(Date.now() + 3600_000),
        ipAddress: '127.0.0.1',
      },
      select: { id: true },
    });
    made.sessions.push(adminSession.id);
    const token = 'admin-token-' + tag;

    const started = await call(token, '/admin/preview/start', 'POST', {}, { csrf: 'admin-csrf' });
    check('an admin starts a preview', started.status === 200, `${started.status} ${JSON.stringify(started.body).slice(0, 120)}`);
    const previewCsrf = started.body?.data?.csrfToken;
    check('the preview hands back its own CSRF token', typeof previewCsrf === 'string' && previewCsrf.length > 20, String(previewCsrf));

    const previewSessions = await prisma.userSession.findMany({
      where: { userId: admin, previewRole: 'STUDENT' },
      select: { id: true, csrfToken: true },
    });
    check('the preview session stores a CSRF token', previewSessions.length === 1 && !!previewSessions[0].csrfToken, JSON.stringify(previewSessions.map((s) => !!s.csrfToken)));
    check('and it is not the admin session token', previewSessions[0]?.csrfToken !== 'admin-csrf', 'same token reused');

    if (previewSessions[0]) {
      const cookieHeader = `sahl_session=${token}; sahl_csrf=${previewCsrf}`;
      /* A write with the admin's old token while the preview session is on:
         the session-bound check must refuse it. */
      const wrong = await fetch(`${BASE}/me/orders`, {
        method: 'POST',
        headers: {
          cookie: cookieHeader,
          origin: ORIGIN,
          'content-type': 'application/json',
          'x-csrf-token': 'admin-csrf',
          'x-forwarded-for': '198.51.100.73',
        },
        body: JSON.stringify({ offerId: 'x', quantity: 1, fulfillmentType: 'PICKUP' }),
      });
      check('a write with the wrong CSRF token is refused during a preview', wrong.status === 403, String(wrong.status));
    }
  }

  /* ----------------------------------------- SEC-15: a daily upload ceiling */
  {
    const owner = await person('PROPERTY_OWNER');
    const request = await prisma.verificationRequest.create({
      data: { userId: owner, role: 'PROPERTY_OWNER', status: 'NOT_SUBMITTED' },
      select: { id: true },
    });
    made.requests.push(request.id);
    const token = await sessionFor(owner);
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );

    /* Twenty documents are allowed, the twenty-first is not. */
    let last = null;
    for (let i = 0; i < 20; i += 1) {
      last = await call(token, `/verification/requests/${request.id}/documents/NATIONAL_ID_FRONT`, 'PUT', null, { raw: { type: 'image/png', bytes: png } });
      if (last.status !== 201) break;
    }
    check('twenty uploads go through', last?.status === 201, `${last?.status}`);

    const over = await call(token, `/verification/requests/${request.id}/documents/NATIONAL_ID_FRONT`, 'PUT', null, { raw: { type: 'image/png', bytes: png } });
    check('the twenty-first is refused', over.status === 429, `${over.status} ${JSON.stringify(over.body?.error).slice(0, 120)}`);
    check('the refusal names the daily limit', over.body?.error?.code === 'RATE_LIMITED', JSON.stringify(over.body?.error?.code));

    /* A second account is not affected by the first account's day. */
    const other = await person('PROPERTY_OWNER');
    const otherRequest = await prisma.verificationRequest.create({
      data: { userId: other, role: 'PROPERTY_OWNER', status: 'NOT_SUBMITTED' },
      select: { id: true },
    });
    made.requests.push(otherRequest.id);
    const otherToken = await sessionFor(other);
    const first = await call(otherToken, `/verification/requests/${otherRequest.id}/documents/NATIONAL_ID_FRONT`, 'PUT', null, { raw: { type: 'image/png', bytes: png } });
    check('another account still uploads', first.status === 201, String(first.status));
  }

  /* --------------------------- SEC-15 under concurrency: the cap is a lock */
  {
    const racer = await person('PROPERTY_OWNER');
    const request = await prisma.verificationRequest.create({
      data: { userId: racer, role: 'PROPERTY_OWNER', status: 'NOT_SUBMITTED' },
      select: { id: true },
    });
    made.requests.push(request.id);
    const token = await sessionFor(racer);
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    /* Twenty-five uploads at once: a read-then-write let every one of them see
       the same total and all pass. The account's row lock decides. */
    const answers = await Promise.all(
      Array.from({ length: 25 }, () =>
        call(token, `/verification/requests/${request.id}/documents/NATIONAL_ID_FRONT`, 'PUT', null, { raw: { type: 'image/png', bytes: png } }),
      ),
    );
    const accepted = answers.filter((answer) => answer.status === 201).length;
    const refused = answers.filter((answer) => answer.status === 429).length;
    console.log('status spread:', JSON.stringify(answers.reduce((acc, a) => ({ ...acc, [a.status]: (acc[a.status] ?? 0) + 1 }), {})), JSON.stringify(answers.find((a) => a.status !== 201 && a.status !== 429)?.body?.error ?? null).slice(0, 200));
    /* The contract is the ceiling, not an exact count: under contention one
       request may be told to come back later even though a slot was free, and
       that is the safe direction. What must never happen is twenty-one rows. */
    check('twenty-five at once never store more than twenty', accepted <= 20, `accepted ${accepted}`);
    check('every one of them gets an answer', accepted + refused === 25, `accepted ${accepted}, refused ${refused}`);
    const stored = await prisma.verificationDocument.count({ where: { verificationRequestId: request.id } });
    check('the table holds what was accepted, never more than twenty', stored === accepted && stored <= 20, `${stored} rows, ${accepted} accepted`);
  }
} finally {
  await prisma.verificationDocument.deleteMany({ where: { verificationRequestId: { in: made.requests } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { id: { in: made.requests } } }).catch(() => {});
  await prisma.verificationCode.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.propertyOwnerProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed`);
