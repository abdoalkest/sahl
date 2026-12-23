/**
 * Approving a provider's verification must actually put them on the site:
 * the restaurant becomes verified and active, and the driver's vehicle becomes
 * verified. Without that, an approved shop still has no visible offers.
 *
 * Everything it creates is removed at the end.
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
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.31', 'x-csrf-token': 'test-csrf', ...(init.headers ?? {}) },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const admin = await prisma.user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
const adminToken = await sessionFor(admin.id);
const created = { users: [], requests: [] };

try {
  /* --- a restaurant owner waiting for review --- */
  const ownerEmail = `verif-shop-${randomUUID()}@example.invalid`;
  const owner = await prisma.user.create({
    data: { email: ownerEmail, phone: `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'صاحب محل فحص', role: 'RESTAURANT_OWNER' },
    select: { id: true },
  });
  created.users.push(owner.id);
  const restaurant = await prisma.restaurant.create({
    data: {
      ownerId: owner.id, name: 'محل فحص', slug: `verif-shop-${randomUUID().slice(0, 8)}`, businessType: 'RESTAURANT',
      addressLine: 'شارع الفحص', area: 'El Geish', city: 'Tanta', phone: '+201200000000',
      verificationStatus: 'PENDING_REVIEW', isActive: false,
    },
    select: { id: true },
  });
  const request = await prisma.verificationRequest.create({
    data: { userId: owner.id, role: 'RESTAURANT_OWNER', status: 'PENDING_REVIEW', submittedAt: new Date() },
    select: { id: true },
  });
  created.requests.push(request.id);

  const decision = await call(adminToken, `/admin/verifications/${request.id}/decision`, {
    method: 'POST',
    body: JSON.stringify({ decision: 'APPROVE' }),
  });
  check('the admin can approve the shop request', decision.status === 200, JSON.stringify(decision.body));

  const after = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { verificationStatus: true, isActive: true, approvedAt: true } });
  check('approving the owner verifies the shop', after.verificationStatus === 'VERIFIED', after.verificationStatus);
  check('approving the owner puts the shop live', after.isActive === true, String(after.isActive));
  check('the approval is dated', after.approvedAt !== null);

  /* --- a driver waiting for review --- */
  const driverEmail = `verif-driver-${randomUUID()}@example.invalid`;
  const driver = await prisma.user.create({
    data: { email: driverEmail, phone: `+2013${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'سواق فحص', role: 'DRIVER' },
    select: { id: true },
  });
  created.users.push(driver.id);
  const profile = await prisma.driverProfile.create({ data: { userId: driver.id, city: 'Tanta' }, select: { id: true } });
  const vehicle = await prisma.vehicle.create({
    data: { driverProfileId: profile.id, make: 'Toyota', model: 'Hiace', year: 2019, plateNumber: `ط ف ${Math.floor(Math.random() * 9000 + 1000)}`, photoUrl: 'https://example.invalid/car.png', color: 'White', seats: 14, status: 'PENDING_REVIEW' },
    select: { id: true },
  });
  const driverRequest = await prisma.verificationRequest.create({
    data: { userId: driver.id, role: 'DRIVER', status: 'PENDING_REVIEW', submittedAt: new Date() },
    select: { id: true },
  });
  created.requests.push(driverRequest.id);

  const driverDecision = await call(adminToken, `/admin/verifications/${driverRequest.id}/decision`, {
    method: 'POST',
    body: JSON.stringify({ decision: 'APPROVE' }),
  });
  check('the admin can approve the driver', driverDecision.status === 200, JSON.stringify(driverDecision.body));
  const vehicleAfter = await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicle.id }, select: { status: true } });
  check('approving the driver verifies the vehicle', vehicleAfter.status === 'VERIFIED', vehicleAfter.status);
} finally {
  await prisma.verificationDocument.deleteMany({ where: { verificationRequestId: { in: created.requests } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { id: { in: created.requests } } });
  for (const id of created.users) {
    await prisma.vehicle.deleteMany({ where: { driverProfile: { userId: id } } }).catch(() => {});
    await prisma.driverProfile.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.restaurant.deleteMany({ where: { ownerId: id } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { actorId: id } }).catch(() => {});
    await prisma.userSession.deleteMany({ where: { userId: id } });
    await prisma.user.delete({ where: { id } }).catch(() => {});
  }
  console.log(`\n${passed} checks passed; the test shops and drivers are removed.`);
  await prisma.$disconnect();
}
