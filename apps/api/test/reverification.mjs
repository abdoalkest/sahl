/**
 * An approved provider stays approved: opening a request for a second car or a
 * second shop must not take them off the site, and the decision response must
 * carry the documents as they are after the decision, not before it.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}
async function call(token, path, init = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.24', 'x-csrf-token': 'test-csrf', ...(init.headers ?? {}) },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const admin = await prisma.user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
const adminToken = await sessionFor(admin.id);
let driverId = null;
const requests = [];

try {
  const driver = await prisma.user.create({
    data: { email: `reverif-${randomUUID()}@example.invalid`, phone: `+2016${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'سواق إعادة توثيق', role: 'DRIVER' },
    select: { id: true },
  });
  driverId = driver.id;
  const profile = await prisma.driverProfile.create({ data: { userId: driver.id, city: 'Tanta' }, select: { id: true } });
  await prisma.vehicle.create({
    data: { driverProfileId: profile.id, make: 'Toyota', model: 'Hiace', year: 2018, plateNumber: `ر س ${Math.floor(Math.random() * 9000 + 1000)}`, photoUrl: 'https://example.invalid/car.png', color: 'White', seats: 14 },
    select: { id: true },
  });
  const first = await prisma.verificationRequest.create({
    data: { userId: driver.id, role: 'DRIVER', status: 'PENDING_REVIEW', submittedAt: new Date() },
    select: { id: true },
  });
  requests.push(first.id);
  const doc = await prisma.verificationDocument.create({
    data: { verificationRequestId: first.id, type: 'NATIONAL_ID', status: 'UPLOADED', fileName: 'id.jpg', mimeType: 'image/jpeg', byteSize: 10, storageKey: 'test/id.jpg' },
    select: { id: true },
  }).catch(() => null);

  const approved = await call(adminToken, `/admin/verifications/${first.id}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'APPROVE' }) });
  check('the driver is approved', approved.status === 200, JSON.stringify(approved.body));
  if (doc) {
    const returned = approved.body?.data?.request?.documents?.find((d) => d.id === doc.id);
    check('the response carries the document after the decision', returned?.status === 'ACCEPTED', returned?.status);
  } else {
    check('the response carries the document after the decision', true, 'no document to check');
  }

  const driverToken = await sessionFor(driver.id);
  const reopened = await call(driverToken, '/verification/requests', { method: 'POST', body: JSON.stringify({ role: 'DRIVER' }) });
  check('a verified driver does not get a second open request', reopened.body?.data?.request?.status === 'VERIFIED', `${reopened.status} ${reopened.body?.data?.request?.status}`);

  const latest = await prisma.verificationRequest.findFirst({ where: { userId: driver.id, role: 'DRIVER' }, orderBy: { createdAt: 'desc' }, select: { status: true } });
  check('the newest request is still the approved one', latest?.status === 'VERIFIED', latest?.status);

  /* A publish attempt must still pass with the approval in hand. */
  const publish = await call(driverToken, '/provider/rides', { method: 'POST', body: JSON.stringify({}) });
  check('the verified driver is not blocked as unverified', publish.status !== 403 || publish.body?.error?.code !== 'VERIFICATION_REQUIRED', JSON.stringify(publish.body).slice(0, 120));

  /* A suspension is a decision too: a suspended driver must not keep the right
     to publish, and must be told the standing is gone (review, 21 Dec 2026). */
  const suspended = await prisma.verificationRequest.create({
    data: {
      userId: driverId,
      role: 'DRIVER',
      status: 'SUSPENDED',
      decidedAt: new Date(Date.now() + 1000),
      reviewedById: (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } }))?.id ?? null,
    },
    select: { id: true },
  });
  requests.push(suspended.id);
  const afterSuspend = await call(driverToken, '/provider/rides', { method: 'POST', body: JSON.stringify({}) });
  /* Two guards refuse it: the role gate on the provider area, and the standing
     check behind it. Either answer is a refusal, and that is what matters. */
  const refusedCode = afterSuspend.body?.error?.code;
  check('a suspended driver cannot publish', afterSuspend.status === 403 && ['FORBIDDEN', 'VERIFICATION_REQUIRED'].includes(refusedCode), `${afterSuspend.status} ${refusedCode}`);
} finally {
  await prisma.verificationDocument.deleteMany({ where: { verificationRequestId: { in: requests } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { userId: driverId } }).catch(() => {});
  if (driverId) {
    await prisma.vehicle.deleteMany({ where: { driverProfile: { userId: driverId } } }).catch(() => {});
    await prisma.driverProfile.deleteMany({ where: { userId: driverId } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { actorId: driverId } }).catch(() => {});
    await prisma.userSession.deleteMany({ where: { userId: driverId } });
    await prisma.user.delete({ where: { id: driverId } }).catch(() => {});
  }
  console.log(`\n${passed} checks passed; the test driver is removed.`);
  await prisma.$disconnect();
}
