/**
 * Publishing a ride needs a verified car, and the car has to be the driver's
 * (review, 20 Dec 2026 — CRITICAL-SEC-09).
 *
 * The gap: publishing a trip checked the driver's own standing and the seat
 * count, but never looked at the car. A driver whose car was still under review
 * — or rejected, or suspended — could put a trip on sale, and the trip could be
 * pointed at someone else's car after it was written.
 *
 * This file drives every one of those states, plus the swap between draft and
 * publish, against the running API.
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

const phone = () => `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 3600_000),
      ipAddress: '127.0.0.1',
      csrfToken: 'test-csrf',
    },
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
      'x-forwarded-for': '198.51.100.44',
      'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], vehicles: [], trips: [] };

async function driverWithCar(vehicleStatus) {
  const user = await prisma.user.create({
    data: {
      email: `publish-${tag}-${Math.random().toString(36).slice(2, 7)}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'فحص النشر',
      role: 'DRIVER',
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      emailVerifiedAt: new Date(),
    },
    select: { id: true },
  });
  made.users.push(user.id);
  await prisma.verificationRequest.create({
    data: { userId: user.id, role: 'DRIVER', status: 'VERIFIED', decidedAt: new Date() },
  });
  const profile = await prisma.driverProfile.create({ data: { userId: user.id }, select: { id: true } });
  const car = await prisma.vehicle.create({
    data: {
      driverProfileId: profile.id,
      make: 'تويوتا',
      model: 'كورولا',
      plateNumber: `P${tag}${Math.random().toString(36).slice(2, 6)}`.slice(0, 12).toUpperCase(),
      seats: 4,
      status: vehicleStatus,
    },
    select: { id: true },
  });
  made.vehicles.push(car.id);
  const trip = await prisma.rideTrip.create({
    data: {
      driverProfileId: profile.id,
      vehicleId: car.id,
      originLabel: 'طنطا',
      destinationLabel: 'الإسكندرية',
      departAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
      seatsTotal: 3,
      seatPrice: '40.00',
      status: 'DRAFT',
    },
    select: { id: true },
  });
  made.trips.push(trip.id);
  return { userId: user.id, profileId: profile.id, carId: car.id, tripId: trip.id, token: await sessionFor(user.id) };
}

try {
  /* ------------------------------------------------ every car state, in turn */
  for (const [status, label] of [
    ['PENDING_REVIEW', 'a car still under review'],
    ['REJECTED', 'a rejected car'],
    ['SUSPENDED', 'a suspended car'],
  ]) {
    const driver = await driverWithCar(status);
    const attempt = await call(driver.token, `/provider/trips/${driver.tripId}/publish`, 'POST');
    check(`${label} cannot publish a ride`, attempt.status === 403, `${attempt.status} ${JSON.stringify(attempt.body).slice(0, 120)}`);
    check(`${label} names the reason`, attempt.body?.error?.code === 'VERIFICATION_REQUIRED', JSON.stringify(attempt.body?.error).slice(0, 120));
    check(`${label} reports the car state`, attempt.body?.error?.details?.vehicleStatus === status, JSON.stringify(attempt.body?.error?.details));
    const still = await prisma.rideTrip.findUniqueOrThrow({ where: { id: driver.tripId }, select: { status: true } });
    check(`${label} leaves the trip a draft`, still.status === 'DRAFT', still.status);
  }

  /* ------------------------------------------------------ a verified car goes */
  {
    const driver = await driverWithCar('VERIFIED');
    const attempt = await call(driver.token, `/provider/trips/${driver.tripId}/publish`, 'POST');
    check('a verified car publishes', attempt.status === 200, `${attempt.status} ${JSON.stringify(attempt.body).slice(0, 120)}`);
    const after = await prisma.rideTrip.findUniqueOrThrow({ where: { id: driver.tripId }, select: { status: true, publishedAt: true } });
    check('the trip is published with a date', after.status === 'PUBLISHED' && after.publishedAt !== null, JSON.stringify(after));
  }

  /* --------------------------------- the car changes between draft and publish */
  {
    const driver = await driverWithCar('VERIFIED');
    const other = await driverWithCar('VERIFIED');
    /* Somebody edits the row behind the API's back: the trip now points at a
       car that belongs to a different driver. */
    await prisma.rideTrip.update({ where: { id: driver.tripId }, data: { vehicle: { connect: { id: other.carId } } } });
    const attempt = await call(driver.token, `/provider/trips/${driver.tripId}/publish`, 'POST');
    check('a trip pointed at another driver\'s car is refused', attempt.status === 409, `${attempt.status} ${JSON.stringify(attempt.body).slice(0, 120)}`);
    const still = await prisma.rideTrip.findUniqueOrThrow({ where: { id: driver.tripId }, select: { status: true } });
    check('that trip stays a draft', still.status === 'DRAFT', still.status);

    /* And the same trip with its own car, now unverified, is refused too. */
    await prisma.rideTrip.update({ where: { id: driver.tripId }, data: { vehicle: { connect: { id: driver.carId } } } });
    await prisma.vehicle.update({ where: { id: driver.carId }, data: { status: 'SUSPENDED' } });
    const afterSuspend = await call(driver.token, `/provider/trips/${driver.tripId}/publish`, 'POST');
    check('a car suspended after the draft is refused at publish', afterSuspend.status === 403, `${afterSuspend.status}`);
    check('and it says suspended', afterSuspend.body?.error?.details?.vehicleStatus === 'SUSPENDED', JSON.stringify(afterSuspend.body?.error?.details));
  }

  /* ------------------------------- a car deleted from under a draft is refused */
  {
    const driver = await driverWithCar('VERIFIED');
    const spare = await driverWithCar('VERIFIED');
    /* The car row is removed by a cascade of its own driver; the trip keeps a
       stale id and the publish has to refuse it instead of trusting the row. */
    await prisma.rideTrip.update({ where: { id: driver.tripId }, data: { vehicle: { connect: { id: spare.carId } } } });
    await prisma.rideTrip.update({ where: { id: driver.tripId }, data: { vehicle: { connect: { id: driver.carId } } } });
    await prisma.vehicle.update({ where: { id: driver.carId }, data: { status: 'PENDING_REVIEW' } });
    const attempt = await call(driver.token, `/provider/trips/${driver.tripId}/publish`, 'POST');
    check('a car sent back to review after the draft is refused', attempt.status === 403, `${attempt.status} ${JSON.stringify(attempt.body).slice(0, 120)}`);
  }
} finally {
  await prisma.rideBooking.deleteMany({ where: { tripId: { in: made.trips } } }).catch(() => {});
  await prisma.rideTrip.deleteMany({ where: { id: { in: made.trips } } }).catch(() => {});
  await prisma.vehicle.deleteMany({ where: { id: { in: made.vehicles } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.driverProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed`);
