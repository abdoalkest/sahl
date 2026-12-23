/**
 * The desk's hand on people and on what is published.
 *
 * An admin can find an account, suspend it with a reason, bring it back and
 * change a role; he can take a unit down and cancel a published ride. Every one
 * of those writes an audit row with who did it and when, the person it happened
 * to is told, and the two dangerous cases are refused: suspending yourself, and
 * removing the last admin.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const env = (() => { try { return readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { return ''; } })();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

const tag = randomUUID().slice(0, 8);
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
      cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN,
      'content-type': 'application/json', 'x-forwarded-for': '198.51.100.83', 'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const made = { users: [], properties: [], trips: [] };

try {
  const mkUser = async (role, name) => (await prisma.user.create({
    data: {
      email: `ap-${role}-${tag}-${Math.floor(Math.random() * 1000)}@example.invalid`,
      phone: phone(), passwordHash: 'x', fullName: name, role, status: 'ACTIVE',
      phoneVerifiedAt: new Date(), emailVerifiedAt: new Date(),
    },
    select: { id: true },
  })).id;

  const admin = await mkUser('ADMIN', 'إدارة');
  const admin2 = await mkUser('ADMIN', 'إدارة تانية');
  const student = await mkUser('STUDENT', 'طالب');
  made.users.push(admin, admin2, student);

  const adminToken = await sessionFor(admin);
  const studentToken = await sessionFor(student);

  const found = await call(adminToken, `/admin/users?q=${encodeURIComponent('طالب')}&role=STUDENT`);
  check('the desk can find an account by name and role', found.status === 200 && (found.body?.data?.users ?? []).some((u) => u.id === student), JSON.stringify(found.body).slice(0, 160));

  const asStudent = await call(studentToken, '/admin/users');
  check('a student cannot open the desk', asStudent.status === 403, String(asStudent.status));

  const self = await call(adminToken, `/admin/users/${admin}/suspend`, 'POST', { reason: 'تجربة إيقاف النفس' });
  check('an admin cannot suspend himself', self.status === 422, String(self.status));

  const noReason = await call(adminToken, `/admin/users/${student}/suspend`, 'POST', { reason: 'x' });
  check('a suspension without a reason is refused', noReason.status === 422, String(noReason.status));

  const suspended = await call(adminToken, `/admin/users/${student}/suspend`, 'POST', { reason: 'شكاوى متكررة من زمايله' });
  check('suspending with a reason goes through', suspended.status === 200 && suspended.body?.data?.user?.status === 'SUSPENDED', JSON.stringify(suspended.body).slice(0, 160));

  const sessionsLeft = await prisma.userSession.count({ where: { userId: student } });
  check('and his sessions are ended', sessionsLeft === 0, String(sessionsLeft));

  const told = await prisma.notification.count({ where: { userId: student } });
  check('and he is told why', told > 0, String(told));

  const twice = await call(adminToken, `/admin/users/${student}/suspend`, 'POST', { reason: 'نفس السبب تاني بالظبط' });
  check('suspending twice is refused', twice.status === 409, String(twice.status));

  const back = await call(adminToken, `/admin/users/${student}/reactivate`, 'POST');
  check('reactivating brings the account back', back.status === 200 && back.body?.data?.user?.status === 'ACTIVE', JSON.stringify(back.body).slice(0, 140));

  const role = await call(adminToken, `/admin/users/${student}/role`, 'POST', { role: 'DRIVER' });
  check('a role can be changed', role.status === 200 && role.body?.data?.user?.role === 'DRIVER', JSON.stringify(role.body).slice(0, 140));

  /* The other admin goes first, so the one holding the session is the last one
     left. Any admin seeded in the database is set aside for this check and put
     back afterwards, because "the last admin" only means anything when he is. */
  const demoted = await call(adminToken, `/admin/users/${admin2}/role`, 'POST', { role: 'STUDENT' });
  check('a second admin can be demoted while another remains', demoted.status === 200, String(demoted.status));
  const others = await prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE', id: { not: admin } }, select: { id: true } });
  if (others.length > 0) {
    await prisma.user.updateMany({ where: { id: { in: others.map((row) => row.id) } }, data: { status: 'SUSPENDED' } });
  }
  const lastAdmin = await call(adminToken, `/admin/users/${admin}/role`, 'POST', { role: 'STUDENT' });
  check('the last admin cannot be demoted', lastAdmin.status === 422, String(lastAdmin.status));
  const lastAdminSuspend = await call(adminToken, `/admin/users/${admin}/suspend`, 'POST', { reason: 'محاولة إيقاف آخر أدمن' });
  check('and cannot be suspended either', lastAdminSuspend.status === 422, String(lastAdminSuspend.status));
  if (others.length > 0) {
    await prisma.user.updateMany({ where: { id: { in: others.map((row) => row.id) } }, data: { status: 'ACTIVE' } });
  }

  const audits = await prisma.auditLog.count({ where: { entityId: student, action: { in: ['USER_SUSPENDED', 'USER_REACTIVATED', 'USER_ROLE_CHANGED'] } } });
  check('every one of those decisions is in the log', audits === 3, String(audits));

  const actor = await prisma.auditLog.findFirst({ where: { entityId: student, action: 'USER_SUSPENDED' }, select: { actorId: true, after: true } });
  check('the log says who did it and why', actor?.actorId === admin && JSON.stringify(actor?.after ?? {}).includes('شكاوى'), JSON.stringify(actor));

  /* ------------------------------------------------- what is published, too */
  const owner = await mkUser('PROPERTY_OWNER', 'صاحب وحدة');
  made.users.push(owner);
  await prisma.verificationRequest.create({ data: { userId: owner, role: 'PROPERTY_OWNER', status: 'VERIFIED', reviewedAt: new Date(), decidedAt: new Date() } });
  const profile = await prisma.propertyOwnerProfile.create({ data: { userId: owner }, select: { id: true } });
  const property = await prisma.property.create({
    data: {
      ownerProfileId: profile.id, title: `وحدة ${tag}`, description: 'وحدة للاختبار في طنطا قريبة من الجامعة',
      propertyType: 'ROOM', area: 'El Geish', city: 'Tanta', addressLine: 'شارع الجيش', monthlyRent: '1500.00',
      rooms: 1, bathrooms: 1, furnishing: 'FURNISHED', status: 'AVAILABLE', publishedAt: new Date(),
    },
    select: { id: true },
  });
  made.properties.push(property.id);

  const takenDown = await call(adminToken, `/admin/properties/${property.id}/status`, 'POST', { status: 'SUSPENDED', reason: 'الصور مش بتاعة الوحدة' });
  check('the desk can take a unit down', takenDown.status === 200 && takenDown.body?.data?.property?.status === 'SUSPENDED', JSON.stringify(takenDown.body).slice(0, 160));
  const unitAudit = await prisma.auditLog.count({ where: { entityId: property.id, action: 'PROPERTY_STATUS_CHANGED' } });
  check('and that is in the log too', unitAudit === 1, String(unitAudit));

  const driver = await mkUser('DRIVER', 'سائق');
  made.users.push(driver);
  await prisma.verificationRequest.create({ data: { userId: driver, role: 'DRIVER', status: 'VERIFIED', reviewedAt: new Date(), decidedAt: new Date() } });
  const driverProfile = await prisma.driverProfile.create({ data: { userId: driver, city: 'Tanta' }, select: { id: true } });
  const vehicle = await prisma.vehicle.create({
    data: { driverProfileId: driverProfile.id, make: 'Toyota', model: 'Corolla', plateNumber: `AP${Math.floor(Math.random() * 9000) + 1000}`, photoUrl: 'https://example.invalid/car.png', seats: 4, status: 'VERIFIED' },
    select: { id: true },
  });
  const trip = await prisma.rideTrip.create({
    data: {
      driverProfileId: driverProfile.id, vehicleId: vehicle.id, originLabel: 'طنطا', destinationLabel: 'المحلة',
      departAt: new Date(Date.now() + 7200_000), seatsTotal: 4, seatPrice: '30.00', status: 'PUBLISHED', publishedAt: new Date(),
    },
    select: { id: true },
  });
  made.trips.push(trip.id);
  const rider = await mkUser('STUDENT', 'راكب');
  made.users.push(rider);
  await prisma.rideBooking.create({
    data: { reference: `AP-${tag}`, tripId: trip.id, studentId: rider, seats: 1, totalAmount: '30.00', status: 'ACCEPTED', decidedAt: new Date() },
  });

  const cancelled = await call(adminToken, `/admin/trips/${trip.id}/cancel`, 'POST', { reason: 'السائق مش هيقدر يروح' });
  check('the desk can cancel a published ride', cancelled.status === 200 && cancelled.body?.data?.trip?.status === 'CANCELLED', JSON.stringify(cancelled.body).slice(0, 160));
  const riderBooking = await prisma.rideBooking.findFirst({ where: { tripId: trip.id }, select: { status: true } });
  check('and the people booked on it are cancelled with it', riderBooking?.status === 'CANCELLED_BY_DRIVER', String(riderBooking?.status));
  const riderTold = await prisma.notification.count({ where: { userId: rider, type: 'RIDE' } });
  check('and the rider is told', riderTold > 0, String(riderTold));
} finally {
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { entityId: { in: [...made.users, ...made.properties, ...made.trips] } } }).catch(() => {});
  await prisma.rideBooking.deleteMany({ where: { tripId: { in: made.trips } } }).catch(() => {});
  await prisma.rideTrip.deleteMany({ where: { id: { in: made.trips } } }).catch(() => {});
  await prisma.vehicle.deleteMany({ where: { driverProfile: { userId: { in: made.users } } } }).catch(() => {});
  await prisma.driverProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.property.deleteMany({ where: { id: { in: made.properties } } }).catch(() => {});
  await prisma.propertyOwnerProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nadmin powers: ${passed} checks passed; the test rows are removed.`);
}
