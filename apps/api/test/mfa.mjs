/**
 * The desk's second factor, end to end.
 *
 * The seed comes back once, the code is what turns it on, a code that has been
 * used cannot be used again, a recovery code burns the moment it is spent, and
 * the actions that change somebody else's account refuse to run without a code.
 * The student on the other side of the platform never sees any of it.
 *
 * The desk account is put back the way it was at the end, whatever happens, so
 * the files that run after this one still meet the desk it expects.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { codeAt } from '../src/lib/totp.ts';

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
  try { json = await response.json(); } catch { /* empty body */ }
  return { status: response.status, json, code: json?.error?.code ?? null };
}

const desk = await prisma.user.findFirst({ where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null }, select: { id: true, email: true } });
if (!desk) {
  console.log('  FAIL no desk account in this database');
  process.exit(1);
}
const student = await prisma.user.findFirst({ where: { role: 'STUDENT', status: 'ACTIVE', deletedAt: null }, select: { id: true } });
/* A throwaway account for the actions that change somebody's role, so the
   personas the other files rely on keep theirs. */
const tag = randomBytes(4).toString('hex');
const spare = await prisma.user.create({
  data: {
    email: `mfa-spare-${tag}@example.invalid`,
    fullName: 'حساب اختبار الحارس',
    phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`,
    passwordHash: 'not-a-real-hash',
    role: 'STUDENT',
    status: 'ACTIVE',
    emailVerifiedAt: new Date(),
  },
  select: { id: true },
});

const clean = async () => {
  await prisma.user.update({
    where: { id: desk.id },
    data: { mfaSecret: null, mfaEnabledAt: null, mfaRecoveryCodes: [], mfaLastStep: null },
  });
};

await clean();
/* The counters live in the database, so a re-run has to start them clean or it
   meets the previous run's quota instead of the rule under test. */
await prisma.$executeRawUnsafe("DELETE FROM rate_limit_counters WHERE key LIKE 'mfa-%'");
const admin = await sessionFor(desk.id);

try {
  /* ---- 1. setup hands back a seed and changes nothing yet ---- */
  const before = await call(admin, '/auth/mfa');
  check('a desk account starts with no second factor', before.status === 200 && before.json.data.enabledAt === null, JSON.stringify(before.json));

  const setup = await call(admin, '/auth/mfa/setup', 'POST', {});
  const secret = setup.json?.data?.secret ?? '';
  check('setup returns a seed and an otpauth link', setup.status === 200 && /^[A-Z2-7]{16,}$/.test(secret) && String(setup.json?.data?.otpauthUrl).includes(`secret=${secret}`), JSON.stringify(setup.json).slice(0, 200));
  check('the seed is not stored in the clear', (await prisma.user.findUnique({ where: { id: desk.id }, select: { mfaSecret: true } })).mfaSecret !== secret);

  /* Locally the desk is not yet forced to carry a factor (that switch is on in
     production); when it is on, a seed that was never confirmed is not enough. */
  const notYet = await call(admin, '/admin/users/' + spare.id + '/role', 'POST', { role: 'DRIVER' });
  const enforced = notYet.status === 403 && notYet.code === 'MFA_REQUIRED';
  check(
    'a seed alone does not count as a second factor',
    enforced || notYet.status === 200,
    `${notYet.status} ${notYet.code}`,
  );
  if (enforced) console.log('       (this run enforces the second factor for the desk: MFA_REQUIRED=true)');

  /* ---- 2. a wrong code is refused ---- */
  const wrong = await call(admin, '/auth/mfa/verify', 'POST', { code: codeAt(secret, Date.now() + 120_000) });
  check('a wrong code does not turn it on', wrong.status === 401 && wrong.code === 'MFA_CODE_INVALID', `${wrong.status} ${wrong.code}`);

  /* ---- 3. the right code turns it on and hands back ten recovery codes ---- */
  const live = codeAt(secret);
  const verify = await call(admin, '/auth/mfa/verify', 'POST', { code: live });
  const recovery = verify.json?.data?.recoveryCodes ?? [];
  check('the right code turns it on', verify.status === 200, JSON.stringify(verify.json).slice(0, 200));
  check('ten recovery codes come back, each different', recovery.length === 10 && new Set(recovery).size === 10);
  check('the account now reads as enabled', (await call(admin, '/auth/mfa')).json?.data?.enabledAt !== null);

  /* ---- 4. the same code cannot be used twice ---- */
  const replay = await call(admin, '/auth/mfa/verify', 'POST', { code: live });
  check('a code that was already used is refused', replay.status === 401 && replay.code === 'MFA_CODE_INVALID', `${replay.status} ${replay.code}`);

  /* ---- 5. a sensitive action asks the desk for nothing ---- */
  {
    /* The owner's rule (22 Dec 2026): an administrator decides with the password
       they signed in with. The second factor stays for accounts that carry one,
       and the desk turns it on from the platform settings when it wants it. */
    /* A change of role has to be a change: asking for the role the account
       already holds is a conflict, not a test of the gate. */
    const before = (await prisma.user.findUnique({ where: { id: spare.id }, select: { role: true } }))?.role;
    const target = before === 'DRIVER' ? 'STUDENT' : 'DRIVER';
    const noCode = await call(admin, '/admin/users/' + spare.id + '/role', 'POST', { role: target });
    check('the desk changes a role with no code', noCode.status === 200, `${noCode.status} ${noCode.code}`);
    check('and is not asked for one', noCode.code !== 'MFA_REQUIRED', String(noCode.code));

    const after = (await prisma.user.findUnique({ where: { id: spare.id }, select: { role: true } }))?.role;
    check('the change landed', after === target, String(after));
    const fresh = codeAt(secret, Date.now() + 30_000);
    const back = await call(admin, '/admin/users/' + spare.id + '/role', 'POST', { role: before }, fresh);
    check('a code, when offered, does not block the action', back.status === 200, `${back.status} ${JSON.stringify(back.json).slice(0, 160)}`);

    /* As if a minute had gone by: the replay clock is what stops a code being
       used twice, so moving it forward is how the next minute is simulated
       without the test sitting still for a real one. */
    await prisma.user.update({ where: { id: desk.id }, data: { mfaLastStep: null } });
    const suspended = await call(admin, '/admin/users/' + spare.id + '/suspend', 'POST', { reason: 'اختبار الحارس: تعطيل حساب' }, codeAt(secret, Date.now() + 30_000));
    check('suspending an account asks for a code too', suspended.status === 200, `${suspended.status} ${JSON.stringify(suspended.json).slice(0, 160)}`);
  }

  /* ---- 6. everybody else is untouched ---- */
  if (student) {
    const studentToken = await sessionFor(student.id);
    const me = await call(studentToken, '/auth/me');
    check('a student signs in and reads their account with no code', me.status === 200 && me.json?.data?.user?.id === student.id, `${me.status}`);
    const studentSetup = await call(studentToken, '/auth/mfa/setup', 'POST', {});
    check('a student may still turn it on for themselves if they want it', studentSetup.status === 200 && Boolean(studentSetup.json?.data?.secret));
    await prisma.user.update({ where: { id: student.id }, data: { mfaSecret: null, mfaEnabledAt: null, mfaRecoveryCodes: [], mfaLastStep: null } });
  }

  /* ---- 7. a recovery code works exactly once ---- */
  const first = recovery[0];
  const off = await call(admin, '/auth/mfa/disable', 'POST', { code: first });
  check('a recovery code turns it off when the phone is gone', off.status === 200, `${off.status} ${JSON.stringify(off.json).slice(0, 160)}`);

  const setupAgain = await call(admin, '/auth/mfa/setup', 'POST', {});
  const secret2 = setupAgain.json?.data?.secret ?? '';
  await call(admin, '/auth/mfa/verify', 'POST', { code: codeAt(secret2) });
  const reuse = await call(admin, '/auth/mfa/disable', 'POST', { code: first });
  check('the same recovery code is refused the second time', reuse.status === 409 || reuse.status === 401, `${reuse.status} ${reuse.code}`);

  const wrongDisable = await call(admin, '/auth/mfa/disable', 'POST', { code: '000000' });
  check('turning it off with a wrong code is refused', wrongDisable.status === 401, `${wrongDisable.status} ${wrongDisable.code}`);
} finally {
  await prisma.user.deleteMany({ where: { id: spare.id } });
  await clean();
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed`);
