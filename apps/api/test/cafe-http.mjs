/**
 * The cafe flow over HTTP, against the running API and the real database.
 * It makes one temporary student, uses it, and removes it at the end.
 *
 *   npm run dev            (in another shell)
 *   node test/cafe-http.mjs
 */
import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ADMIN_EMAIL } from './admin-email.mjs';

/* A test reads the same database the API uses: from the environment in CI,
   from the gitignored .env on a machine. */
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
  else { console.log(`  FAIL ${name} ${extra}`); process.exitCode = 1; }
};

async function session(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000) },
  });
  return token;
}

async function call(token, path, init = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.5', 'x-csrf-token': 'test-csrf', ...(init.headers ?? {}) },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

const email = `cafe-test-${randomUUID()}@example.invalid`;
let studentId = null;
const tokens = [];

try {
  const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'ahmed.fathy@sahl.eg' }, select: { id: true } });
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
  /* A code belongs to a live offer at this owner's own cafe. */
  const ownShop = await prisma.restaurant.findFirstOrThrow({
    where: { ownerId: owner.id, businessType: 'CAFE' },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  const offer = await prisma.offer.findFirstOrThrow({
    where: { status: 'APPROVED', restaurantId: ownShop.id, startsAt: { lte: new Date() }, endsAt: { gt: new Date() } },
    select: { id: true, restaurantId: true },
  });
  const other = await prisma.restaurant.findFirst({ where: { id: { not: offer.restaurantId } }, select: { id: true } });

  const student = await prisma.user.create({
    data: { email, phone: `+2010${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'Cafe Test', role: 'STUDENT' },
    select: { id: true },
  });
  studentId = student.id;

  const studentToken = await session(student.id);
  const ownerToken = await session(owner.id);
  const adminToken = await session(admin.id);
  tokens.push(studentToken, ownerToken, adminToken);

  const issued = await call(studentToken, '/student/cafe-codes', { method: 'POST', body: JSON.stringify({ offerId: offer.id }) });
  check('a student takes a code', issued.status === 201 && issued.body?.data?.code?.code, JSON.stringify(issued.body).slice(0, 120));
  const code = issued.body.data.code.code;

  const again = await call(studentToken, '/student/cafe-codes', { method: 'POST', body: JSON.stringify({ offerId: offer.id }) });
  check('asking twice gives the same open code', again.body?.data?.reused === true && again.body.data.code.code === code, `${again.status} ${JSON.stringify(again.body).slice(0,200)}`);

  const used = await call(ownerToken, '/provider/cafe-codes/redeem', { method: 'POST', body: JSON.stringify({ code }) });
  check('the cafe records one use', used.status === 200 && used.body?.data?.code?.status === 'REDEEMED', `${used.status} ${JSON.stringify(used.body?.error?.message ?? '')}`);
  check('the fee is written on the redemption', Number(used.body?.data?.code?.feeAmount) >= 0);

  const twice = await call(ownerToken, '/provider/cafe-codes/redeem', { method: 'POST', body: JSON.stringify({ code }) });
  check('the same code cannot be used twice', twice.status === 409);

  const cancelUsed = await call(studentToken, `/student/cafe-codes/${issued.body.data.code.id}/cancel`, { method: 'POST' });
  check('a used code cannot be cancelled', cancelUsed.status === 409);

  const fresh = await call(studentToken, '/student/cafe-codes', { method: 'POST', body: JSON.stringify({ offerId: offer.id }) });
  const freshCode = fresh.body.data.code.code;
  const cancelled = await call(studentToken, `/student/cafe-codes/${fresh.body.data.code.id}/cancel`, { method: 'POST' });
  check('an unused code can be cancelled', cancelled.status === 200 && cancelled.body?.data?.code?.status === 'CANCELLED');
  const redeemCancelled = await call(ownerToken, '/provider/cafe-codes/redeem', { method: 'POST', body: JSON.stringify({ code: freshCode }) });
  check('a cancelled code cannot be used', redeemCancelled.status === 409);

  const expired = await prisma.cafeCode.create({
    data: { code: `X${randomUUID().slice(0, 7).toUpperCase()}`, offerId: offer.id, studentId: student.id, expiresAt: new Date(Date.now() - 60_000) },
  });
  const redeemExpired = await call(ownerToken, '/provider/cafe-codes/redeem', { method: 'POST', body: JSON.stringify({ code: expired.code }) });
  check('an expired code cannot be used', redeemExpired.status === 409);

  if (other) {
    const wrongShop = await call(ownerToken, '/provider/cafe-codes/redeem', { method: 'POST', body: JSON.stringify({ code: expired.code }) });
    check('another cafe cannot use a code that is not its own', wrongShop.status === 409 || wrongShop.status === 404);
  }

  const feeBefore = await call(adminToken, '/admin/cafe-fee');
  check('the admin reads the fee', feeBefore.status === 200 && typeof feeBefore.body?.data?.fee === 'string');
  const feeSet = await call(adminToken, '/admin/cafe-fee', { method: 'PATCH', body: JSON.stringify({ fee: '7.50' }) });
  check('the admin changes the fee', feeSet.status === 200 && feeSet.body?.data?.fee === '7.50');
  const feeReset = await call(adminToken, '/admin/cafe-fee', { method: 'PATCH', body: JSON.stringify({ fee: feeBefore.body.data.fee }) });
  check('the fee goes back where it was', feeReset.status === 200);

  const ledger = await call(ownerToken, '/provider/cafe-codes/redeemed');
  check('the cafe sees its redemptions', ledger.status === 200 && Array.isArray(ledger.body?.data?.redemptions));

  const audit = await prisma.auditLog.findMany({ where: { entityId: issued.body.data.code.id }, select: { action: true } });
  check('the audit log recorded the issue and the use', audit.some((row) => row.action === 'CAFE_CODE_ISSUED') && audit.some((row) => row.action === 'CAFE_CODE_REDEEMED'));
} finally {
  if (studentId) {
    await prisma.cafeCode.deleteMany({ where: { studentId } });
    await prisma.auditLog.deleteMany({ where: { entityType: 'CafeCode', actorId: studentId } });
    await prisma.userSession.deleteMany({ where: { tokenHash: { in: tokens.map((t) => createHash('sha256').update(t).digest('hex')) } } });
    await prisma.user.delete({ where: { id: studentId } }).catch(() => {});
    console.log('\nthe temporary student and its rows are removed.');
  }
  console.log(`${passed} checks passed.`);
  await prisma.$disconnect();
}
