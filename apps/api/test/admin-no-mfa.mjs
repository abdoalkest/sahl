/**
 * The desk answers nobody (owner, 22 Dec 2026).
 *
 * A second factor used to stand in front of every decision the desk makes: a
 * verification, a publication, a role change. On a demo that is one person
 * waiting for their own phone. An administrator now decides with the password
 * they signed in with, and the second factor is an option the desk can turn on,
 * off by default.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

const phone = () => `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}

async function call(token, path, method = 'GET', body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      cookie: `sahl_session=${token}; sahl_csrf=test-csrf`,
      origin: ORIGIN,
      'content-type': 'application/json',
      'x-forwarded-for': '198.51.100.88',
      'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], requests: [] };

async function person(role) {
  const user = await prisma.user.create({
    data: {
      email: `nomfa-${role.toLowerCase()}-${tag}-${made.users.length}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'فحص الكود',
      role,
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: new Date(),
      /* No second factor on this account at all: exactly the account that was
         being stopped with a six digit code. */
      mfaSecret: null,
      mfaEnabledAt: null,
    },
    select: { id: true },
  });
  made.users.push(user.id);
  return { id: user.id, token: await sessionFor(user.id) };
}

const desk = await person('ADMIN');
const student = await person('STUDENT');

try {
  /* A real document waiting for a decision: a student asked to be verified. */
  const request = await prisma.verificationRequest.create({
    data: {
      userId: student.id,
      role: 'DRIVER',
      status: 'PENDING_REVIEW',
      submittedAt: new Date(),
    },
    select: { id: true },
  });
  made.requests.push(request.id);

  const decision = await call(desk.token, `/admin/verifications/${request.id}/decision`, 'POST', {
    decision: 'APPROVE',
    reason: 'documents checked',
  });
  check('the desk decides a verification with no code', decision.status === 200, `${decision.status} ${JSON.stringify(decision.body)}`);
  check('no second-factor screen was asked for', decision.body?.error?.code !== 'MFA_REQUIRED', JSON.stringify(decision.body?.error ?? {}).slice(0, 160));

  const after = await prisma.verificationRequest.findUnique({ where: { id: request.id }, select: { status: true } });
  check('the decision landed', after?.status === 'VERIFIED', String(after?.status));

  /* Nobody else gained anything: a student cannot decide a verification, and
     the answer there is a role refusal, not a code request. */
  const refused = await call(student.token, `/admin/verifications/${request.id}/decision`, 'POST', { decision: 'APPROVE' });
  check('a student is still refused', refused.status === 403 || refused.status === 401, `${refused.status} ${JSON.stringify(refused.body).slice(0, 120)}`);
  check('and is not asked for a code either', refused.body?.error?.code !== 'MFA_REQUIRED', JSON.stringify(refused.body?.error ?? {}).slice(0, 160));

  console.log(`admin-no-mfa: ${passed} checks`);
} finally {
  await prisma.verificationRequest.deleteMany({ where: { id: { in: made.requests } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } });
  await prisma.user.deleteMany({ where: { id: { in: made.users } } });
  await prisma.$disconnect();
}
