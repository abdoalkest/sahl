/**
 * Getting back in after losing the phone.
 *
 * Two ways, neither of them a back door: a colleague with a working code clears
 * the factor in a minute and signs their name to it, or a desk with nobody else
 * in it waits twenty-four hours on a code sent to the mailbox while everybody
 * is told the wait has started. A cleared factor takes the old recovery codes
 * with it.
 *
 * The desk and the spare admin are put back the way they were whatever happens.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { codeAt } from '../src/lib/totp.ts';

const env = (() => {
  try { return readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { return ''; }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 240)}`); process.exitCode = 1; }
};

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}

async function call(token, path, method = 'GET', body, code) {
  const headers = { 'content-type': 'application/json', origin: ORIGIN, 'x-csrf-token': 'test-csrf' };
  if (token) headers.cookie = `sahl_session=${token}; sahl_csrf=test-csrf`;
  if (code) headers['x-mfa-code'] = code;
  const response = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null;
  try { json = await response.json(); } catch { /* empty */ }
  return { status: response.status, json, code: json?.error?.code ?? null };
}

const clear = (id) => prisma.user.update({ where: { id }, data: { mfaSecret: null, mfaEnabledAt: null, mfaRecoveryCodes: [], mfaLastStep: null } });

const desk = await prisma.user.findFirst({ where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null }, select: { id: true, email: true, fullName: true } });
const student = await prisma.user.findFirst({ where: { role: 'STUDENT', status: 'ACTIVE', deletedAt: null }, select: { id: true } });
const tag = randomBytes(4).toString('hex');

/* A second desk account, so "another admin can clear it" has somebody to be. */
const colleague = await prisma.user.create({
  data: {
    email: `mfa-colleague-${tag}@example.invalid`,
    fullName: 'زميل في المكتب',
    phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`,
    passwordHash: 'not-a-real-hash',
    role: 'ADMIN',
    status: 'ACTIVE',
    emailVerifiedAt: new Date(),
  },
  select: { id: true },
});

await clear(desk.id);
/* The counters live in the database, so a re-run has to start them clean or it
   meets the previous run's quota instead of the rule under test. */
await prisma.$executeRawUnsafe("DELETE FROM rate_limit_counters WHERE key LIKE 'mfa-recovery-%'");
const deskSession = await sessionFor(desk.id);
const colleagueSession = await sessionFor(colleague.id);
let enrolledSecret = '';
const parked = [];

/** A code that has not been spent yet: the replay clock is moved on by hand,
    which is what the next minute of real time would do. */
async function freshCode(userId, secret) {
  await prisma.user.update({ where: { id: userId }, data: { mfaLastStep: null } });
  return codeAt(secret, Date.now() + 30_000);
}

/** Enrol the desk through the API and keep the seed, so codes can be minted. */
async function enrolDesk() {
  const setup = await call(deskSession, '/auth/mfa/setup', 'POST', {});
  const secret = setup.json?.data?.secret ?? '';
  const verify = await call(deskSession, '/auth/mfa/verify', 'POST', { code: codeAt(secret) });
  enrolledSecret = secret;
  return verify.json?.data?.recoveryCodes ?? [];
}

try {
  const recoveryCodes = await enrolDesk();
  check('the desk is enrolled with ten codes before any recovery', recoveryCodes.length === 10);

  /* ---- 1. another admin clears it, with their own code, and signs the log ---- */
  const colleagueSetup = await call(colleagueSession, '/auth/mfa/setup', 'POST', {});
  await call(colleagueSession, '/auth/mfa/verify', 'POST', { code: codeAt(colleagueSetup.json?.data?.secret ?? '') });

  const colleagueSecret = colleagueSetup.json?.data?.secret ?? '';
  const noReason = await call(colleagueSession, `/admin/users/${desk.id}/mfa-reset`, 'POST', {}, await freshCode(colleague.id, colleagueSecret));
  check('a reset without a reason is refused', noReason.status === 422 && noReason.code === 'VALIDATION_ERROR', `${noReason.status} ${noReason.code}`);

  const reset = await call(
    colleagueSession,
    `/admin/users/${desk.id}/mfa-reset`,
    'POST',
    { reason: 'ضيّع تليفونه، وأنا شفته بعيني' },
    await freshCode(colleague.id, colleagueSecret),
  );
  check('another admin clears the lost device', reset.status === 200, `${reset.status} ${JSON.stringify(reset.json).slice(0, 160)}`);
  const afterReset = await prisma.user.findUnique({ where: { id: desk.id }, select: { mfaSecret: true, mfaEnabledAt: true, mfaRecoveryCodes: true } });
  check('the factor is gone from the row', afterReset.mfaSecret === null && afterReset.mfaEnabledAt === null && afterReset.mfaRecoveryCodes.length === 0);
  const audit = await prisma.auditLog.findFirst({ where: { action: 'MFA_RESET_BY_ADMIN', entityId: desk.id }, orderBy: { createdAt: 'desc' } });
  check('the log names who cleared it and why', audit?.actorId === colleague.id && String(JSON.stringify(audit?.after)).includes('ضيّع تليفونه'));
  const told = await prisma.notification.findFirst({ where: { userId: desk.id, type: 'ACCOUNT' }, orderBy: { createdAt: 'desc' } });
  check('the owner is told it happened', Boolean(told?.titleAr?.includes('اتشال')));

  /* ---- 2. the old codes die with the reset ---- */
  await enrolDesk();
  await call(colleagueSession, `/admin/users/${desk.id}/mfa-reset`, 'POST', { reason: 'تاني، للتأكد إن الأكواد بتبطل' }, await freshCode(colleague.id, colleagueSecret));
  const staleCode = await call(deskSession, '/auth/mfa/disable', 'POST', { code: recoveryCodes[0] });
  check('an old recovery code does not work after a reset', staleCode.status === 409 || staleCode.status === 401, `${staleCode.status} ${staleCode.code}`);

  /* ---- 3. no permission, no reset ---- */
  const studentToken = await sessionFor(student.id);
  const notAdmin = await call(studentToken, `/admin/users/${desk.id}/mfa-reset`, 'POST', { reason: 'مش من حقي أعمل كده' });
  check('a student cannot clear anybody\'s factor', notAdmin.status === 403 || notAdmin.status === 401, `${notAdmin.status} ${notAdmin.code}`);

  await enrolDesk();
  const selfReset = await call(deskSession, `/admin/users/${desk.id}/mfa-reset`, 'POST', { reason: 'أنا عايز أشيله بنفسي' }, await freshCode(desk.id, enrolledSecret));
  check('an admin cannot clear his own factor with his own code', selfReset.status === 409, `${selfReset.status} ${selfReset.code}`);

  /* ---- 4. the lone admin: a day's wait, and everybody told at once ---- */
  /* "Nobody else in the desk" has to be true in the database, not assumed: the
     other admins are put aside for the length of this check and put back after. */
  const others = await prisma.user.findMany({
    where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null, id: { not: desk.id } },
    select: { id: true },
  });
  parked.push(...others.map((row) => row.id));
  await prisma.user.updateMany({ where: { id: { in: parked } }, data: { status: 'SUSPENDED' } });
  const requested = await call(deskSession, '/auth/mfa/recovery/request', 'POST', {});
  check('a lone admin may ask for the email path', requested.status === 200, `${requested.status} ${JSON.stringify(requested.json).slice(0, 160)}`);
  const availableAt = new Date(requested.json?.data?.availableAt ?? 0);
  check('the wait is twenty-four hours, not a minute', availableAt.getTime() - Date.now() > 23 * 3600_000);
  const announced = await prisma.notification.findFirst({ where: { userId: desk.id, type: 'ACCOUNT' }, orderBy: { createdAt: 'desc' } });
  check('the request is announced the moment it is made', Boolean(announced?.titleAr?.includes('استرجاع')));

  const early = await call(deskSession, '/auth/mfa/recovery/confirm', 'POST', { code: requested.json?.data?.code ?? '000000' });
  check('confirming before the wait is over changes nothing', early.status === 409 && early.code === 'CONFLICT', `${early.status} ${early.code}`);
  const stillOn = await prisma.user.findUnique({ where: { id: desk.id }, select: { mfaEnabledAt: true } });
  check('the factor is still on during the wait', stillOn.mfaEnabledAt !== null);

  /* As if the day had passed: only the clock moves. */
  await prisma.mfaRecoveryRequest.updateMany({ where: { userId: desk.id, usedAt: null }, data: { availableAt: new Date(Date.now() - 60_000) } });
  const wrongCode = await call(deskSession, '/auth/mfa/recovery/confirm', 'POST', { code: '111111' });
  check('a wrong code after the wait is refused', wrongCode.status === 401, `${wrongCode.status} ${wrongCode.code}`);
  const done = await call(deskSession, '/auth/mfa/recovery/confirm', 'POST', { code: requested.json?.data?.code ?? '' });
  check('the right code after the wait clears it', done.status === 200, `${done.status} ${JSON.stringify(done.json).slice(0, 160)}`);
  const cleared = await prisma.user.findUnique({ where: { id: desk.id }, select: { mfaSecret: true, mfaEnabledAt: true } });
  check('the factor is off after the recovery', cleared.mfaSecret === null && cleared.mfaEnabledAt === null);
  const twice = await call(deskSession, '/auth/mfa/recovery/confirm', 'POST', { code: requested.json?.data?.code ?? '' });
  check('the same recovery cannot be spent twice', twice.status === 404, `${twice.status} ${twice.code}`);

  /* ---- 5. with a colleague present, the day-long path is not offered ---- */
  await prisma.user.updateMany({ where: { id: { in: parked } }, data: { status: 'ACTIVE' } });
  await prisma.user.update({ where: { id: colleague.id }, data: { status: 'ACTIVE' } });
  await enrolDesk();
  /* The request route is limited to three an hour; this run has already spent
     some of that, and the question here is the rule, not the limiter. */
  await prisma.$executeRawUnsafe("DELETE FROM rate_limit_counters WHERE key LIKE 'mfa-recovery-request:%'");
  const withColleague = await call(deskSession, '/auth/mfa/recovery/request', 'POST', {});
  check('with another admin around, the desk is pointed at them instead', withColleague.status === 409, `${withColleague.status} ${withColleague.code}`);
} finally {
  if (parked.length) await prisma.user.updateMany({ where: { id: { in: parked } }, data: { status: 'ACTIVE' } });
  await prisma.mfaRecoveryRequest.deleteMany({ where: { userId: desk.id } });
  await clear(desk.id);
  await prisma.user.deleteMany({ where: { id: colleague.id } });
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed`);
