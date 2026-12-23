/**
 * The request lifecycle (audit 3.1): only the moves in the table go through,
 * a refusal must say why, and every change reaches the other side.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 220)}`); process.exitCode = 1; }
};

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}
async function call(token, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.16', 'x-csrf-token': 'test-csrf' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const made = { users: [], trips: [], bookings: [] };
const suffix = randomUUID().slice(0, 8);

async function person(role, name) {
  const user = await prisma.user.create({
    data: {
      email: `${role.toLowerCase()}-${suffix}-${made.users.length}@example.invalid`,
      phone: `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`,
      passwordHash: 'x',
      fullName: name,
      role,
    },
    select: { id: true },
  });
  made.users.push(user.id);
  return user.id;
}

try {
  const driverId = await person('DRIVER', 'سواق اختبار دورة الحياة');
  const studentId = await person('STUDENT', 'طالب اختبار دورة الحياة');
  const profile = await prisma.driverProfile.create({ data: { userId: driverId, city: 'Tanta' }, select: { id: true } });
  const vehicle = await prisma.vehicle.create({
    data: { driverProfileId: profile.id, make: 'Toyota', model: 'Hiace', year: 2019, plateNumber: `ل ح ${Math.floor(Math.random() * 9000 + 1000)}`, photoUrl: 'https://example.invalid/car.png', color: 'White', seats: 14 },
    select: { id: true },
  });
  const trip = await prisma.rideTrip.create({
    data: {
      driverProfileId: profile.id,
      vehicleId: vehicle.id,
      originLabel: 'طنطا',
      destinationLabel: 'جامعة طنطا',
      departAt: new Date(Date.now() + 6 * 3600_000),
      seatsTotal: 4,
      seatPrice: '20.00',
      status: 'PUBLISHED',
      publishedAt: new Date(),
    },
    select: { id: true },
  });
  made.trips.push(trip.id);

  const booking = async () => {
    const row = await prisma.rideBooking.create({
      data: { reference: `LT-${randomUUID().slice(0, 8)}`, tripId: trip.id, studentId, seats: 1, totalAmount: '20.00' },
      select: { id: true },
    });
    made.bookings.push(row.id);
    return row.id;
  };

  const driverToken = await sessionFor(driverId);
  const studentToken = await sessionFor(studentId);

  /* 1. an illegal jump: a request that was never accepted cannot be completed */
  const first = await booking();
  const jump = await call(driverToken, `/provider/bookings/${first}/decision`, { decision: 'COMPLETE' });
  check('a request cannot be completed before it is accepted', jump.status === 409, `${jump.status} ${JSON.stringify(jump.body?.error?.code)}`);

  /* 2. a refusal without a reason is refused */
  const noReason = await call(driverToken, `/provider/bookings/${first}/decision`, { decision: 'REJECT' });
  check('a decline without a reason is rejected', noReason.status === 422, noReason.status);

  /* 3. a refusal with a reason goes through, and the reason is kept */
  const declined = await call(driverToken, `/provider/bookings/${first}/decision`, { decision: 'REJECT', reason: 'الرحلة اتملت' });
  check('a decline with a reason goes through', declined.status === 200, JSON.stringify(declined.body));
  const stored = await prisma.rideBooking.findUniqueOrThrow({ where: { id: first }, select: { status: true, cancelReason: true } });
  check('the reason is stored on the booking', stored.status === 'REJECTED' && stored.cancelReason === 'الرحلة اتملت', JSON.stringify(stored));
  const told = await prisma.notification.count({ where: { userId: studentId, type: 'RIDE' } });
  check('the student is told about the decline', told >= 1, told);

  /* 4. a finished booking stays finished */
  const again = await call(driverToken, `/provider/bookings/${first}/decision`, { decision: 'ACCEPT' });
  check('a declined booking cannot be accepted afterwards', again.status === 409, again.status);

  /* 5. the full happy path: request, accept, complete */
  const second = await booking();
  const accepted = await call(driverToken, `/provider/bookings/${second}/decision`, { decision: 'ACCEPT' });
  check('an accepted request goes through', accepted.status === 200, JSON.stringify(accepted.body));
  const seats = await prisma.rideTrip.findUniqueOrThrow({ where: { id: trip.id }, select: { seatsBooked: true } });
  check('accepting takes the seat', seats.seatsBooked === 1, seats.seatsBooked);
  const completed = await call(driverToken, `/provider/bookings/${second}/decision`, { decision: 'COMPLETE' });
  check('an accepted booking can be completed', completed.status === 200, JSON.stringify(completed.body));
  const done = await prisma.rideBooking.findUniqueOrThrow({ where: { id: second }, select: { status: true } });
  check('the booking ends as completed', done.status === 'COMPLETED', done.status);
  const reopen = await call(driverToken, `/provider/bookings/${second}/decision`, { decision: 'ACCEPT' });
  check('a completed booking cannot be reopened', reopen.status === 409, reopen.status);

  /* 6. the student's own cancel returns the seat */
  const third = await booking();
  await call(driverToken, `/provider/bookings/${third}/decision`, { decision: 'ACCEPT' });
  const cancelled = await call(studentToken, `/me/ride-bookings/${third}/cancel`, {});
  check('the student can cancel an accepted booking', cancelled.status === 200, JSON.stringify(cancelled.body));
  const back = await prisma.rideTrip.findUniqueOrThrow({ where: { id: trip.id }, select: { seatsBooked: true } });
  check('cancelling gives the seat back', back.seatsBooked === 1, back.seatsBooked);
  const twice = await call(studentToken, `/me/ride-bookings/${third}/cancel`, {});
  check('cancelling twice is refused', twice.status === 409, twice.status);
} finally {
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.rideBookingStatusEvent.deleteMany({ where: { bookingId: { in: made.bookings } } }).catch(() => {});
  await prisma.payment.deleteMany({ where: { rideBookingId: { in: made.bookings } } }).catch(() => {});
  await prisma.rideBooking.deleteMany({ where: { id: { in: made.bookings } } }).catch(() => {});
  await prisma.rideTrip.deleteMany({ where: { id: { in: made.trips } } }).catch(() => {});
  await prisma.vehicle.deleteMany({ where: { driverProfile: { userId: { in: made.users } } } }).catch(() => {});
  await prisma.driverProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test people are removed.`);
  await prisma.$disconnect();
}
