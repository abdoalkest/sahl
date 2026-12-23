/**
 * A driver's rating is earned one finished ride at a time.
 *
 * The student can only review a trip he completed, and the driver's page shows
 * the average of every published review of every trip that driver drove. A
 * hidden review stops counting, and one driver's reviews never land on another.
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 220)}`); process.exitCode = 1; }
};

const tag = randomUUID().slice(0, 8);
const phone = () => `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
const plate = () => `DRV${Math.floor(Math.random() * 9000 + 1000)}`;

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
      'content-type': 'application/json', 'x-forwarded-for': '198.51.100.71', 'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const made = { users: [], drivers: [], trips: [], bookings: [], reviews: [] };

try {
  const studentId = (await prisma.user.create({
    data: { email: `drv-st-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب راكب', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const strangerId = (await prisma.user.create({
    data: { email: `drv-st2-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب تاني', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  made.users.push(studentId, strangerId);

  async function makeDriver(label) {
    const userId = (await prisma.user.create({
      data: { email: `drv-${label}-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: `سائق ${label}`, role: 'DRIVER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
      select: { id: true },
    })).id;
    await prisma.verificationRequest.create({
      data: { userId, role: 'DRIVER', status: 'VERIFIED', reviewedAt: new Date(), decidedAt: new Date() },
    });
    const profile = await prisma.driverProfile.create({ data: { userId, city: 'Tanta' }, select: { id: true } });
    const vehicle = await prisma.vehicle.create({
      data: { driverProfileId: profile.id, make: 'Toyota', model: 'Corolla', plateNumber: plate(), photoUrl: 'https://example.invalid/car.png', color: 'WHITE', seats: 4, status: 'VERIFIED' },
      select: { id: true },
    });
    const trip = await prisma.rideTrip.create({
      data: {
        driverProfileId: profile.id, vehicleId: vehicle.id, originLabel: 'Tanta University', destinationLabel: 'El Geish',
        departAt: new Date(Date.now() + 3600_000), seatsTotal: 4, seatPrice: '25.00', status: 'PUBLISHED', publishedAt: new Date(),
      },
      select: { id: true },
    });
    made.users.push(userId);
    made.drivers.push(profile.id);
    made.trips.push(trip.id);
    return { userId, profileId: profile.id, tripId: trip.id };
  }

  const driver = await makeDriver('one');
  const other = await makeDriver('two');

  const token = await sessionFor(studentId);
  const otherToken = await sessionFor(strangerId);

  const beforeFinish = await call(token, '/me/reviews', 'POST', { targetType: 'TRIP', targetId: driver.tripId, rating: 5, comment: 'رحلة حلوة' });
  check('a review without a finished ride is refused', beforeFinish.status === 403, JSON.stringify(beforeFinish.body).slice(0, 160));

  const empty = await call(token, `/public/reviews?targetType=DRIVER&targetId=${driver.profileId}`);
  check('a new driver shows no rating at all', empty.status === 200 && empty.body?.data?.count === 0 && empty.body?.data?.average === null, JSON.stringify(empty.body).slice(0, 160));

  const booking = await prisma.rideBooking.create({
    data: { reference: `DRV-${tag}-1`, tripId: driver.tripId, studentId, seats: 1, totalAmount: '25.00', status: 'COMPLETED', decidedAt: new Date() },
    select: { id: true },
  });
  made.bookings.push(booking.id);

  const review = await call(token, '/me/reviews', 'POST', { targetType: 'TRIP', targetId: driver.tripId, rating: 5, comment: 'وصلني في معاده والسواقة هادية.' });
  check('after a finished ride the review goes through', review.status === 201, JSON.stringify(review.body).slice(0, 180));
  const reviewId = review.body?.data?.review?.id;
  if (reviewId) made.reviews.push(reviewId);

  const one = await call(token, `/public/reviews?targetType=DRIVER&targetId=${driver.profileId}`);
  check('the driver page carries the rating', one.body?.data?.average === 5 && one.body?.data?.count === 1, JSON.stringify(one.body).slice(0, 200));
  check('with the words the student wrote', (one.body?.data?.reviews ?? [])[0]?.comment?.includes('السواقة'), JSON.stringify(one.body?.data?.reviews?.[0] ?? {}));

  const otherDriver = await call(token, `/public/reviews?targetType=DRIVER&targetId=${other.profileId}`);
  check('the other driver is untouched', otherDriver.body?.data?.count === 0, JSON.stringify(otherDriver.body).slice(0, 160));

  const twice = await call(token, '/me/reviews', 'POST', { targetType: 'TRIP', targetId: driver.tripId, rating: 1, comment: 'تاني' });
  check('one student cannot review the same trip twice', twice.status === 409, String(twice.status));

  const otherBooking = await prisma.rideBooking.create({
    data: { reference: `DRV-${tag}-2`, tripId: driver.tripId, studentId: strangerId, seats: 1, totalAmount: '25.00', status: 'COMPLETED', decidedAt: new Date() },
    select: { id: true },
  });
  made.bookings.push(otherBooking.id);
  const second = await call(otherToken, '/me/reviews', 'POST', { targetType: 'TRIP', targetId: driver.tripId, rating: 4 });
  check('a second rider can add his own', second.status === 201, JSON.stringify(second.body).slice(0, 160));
  if (second.body?.data?.review?.id) made.reviews.push(second.body.data.review.id);

  const two = await call(token, `/public/reviews?targetType=DRIVER&targetId=${driver.profileId}`);
  check('the average moves with both', two.body?.data?.average === 4.5 && two.body?.data?.count === 2, JSON.stringify(two.body?.data ?? {}).slice(0, 160));

  await prisma.review.update({ where: { id: made.reviews[0] }, data: { status: 'HIDDEN' } });
  const hidden = await call(token, `/public/reviews?targetType=DRIVER&targetId=${driver.profileId}`);
  check('a hidden review stops counting', hidden.body?.data?.count === 1 && hidden.body?.data?.average === 4, JSON.stringify(hidden.body?.data ?? {}).slice(0, 160));

  /* The number beside a driver is his whole record, not the page of twenty the
     screen shows: twenty-five reviews, and the average has to be the average. */
  const busy = await makeDriver('three');
  let total = 0;
  for (let i = 0; i < 25; i += 1) {
    const rider = await prisma.user.create({
      data: { email: `drv-busy-${i}-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: `راكب ${i}`, role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
      select: { id: true },
    });
    made.users.push(rider.id);
    const booking = await prisma.rideBooking.create({
      data: { reference: `BUSY-${tag}-${i}`, tripId: busy.tripId, studentId: rider.id, seats: 1, totalAmount: '25.00', status: 'COMPLETED', decidedAt: new Date() },
      select: { id: true },
    });
    made.bookings.push(booking.id);
    const rating = i % 5 === 0 ? 4 : 3;
    total += rating;
    const row = await prisma.review.create({
      data: { authorId: rider.id, targetType: 'TRIP', targetId: busy.tripId, rating, status: 'PUBLISHED', sourceType: 'RIDE_BOOKING', sourceId: booking.id },
      select: { id: true },
    });
    made.reviews.push(row.id);
  }
  const busyAnswer = await call(token, `/public/reviews?targetType=DRIVER&targetId=${busy.profileId}`);
  check('the count covers every published review, not the page of twenty', busyAnswer.body?.data?.count === 25, String(busyAnswer.body?.data?.count));
  check(
    'and the average is the average of all of them',
    busyAnswer.body?.data?.average === Number((total / 25).toFixed(2)),
    `${busyAnswer.body?.data?.average} vs ${(total / 25).toFixed(2)}`,
  );
  check('while the list still shows the newest twenty', (busyAnswer.body?.data?.reviews ?? []).length === 20, String((busyAnswer.body?.data?.reviews ?? []).length));

  const catalog = await fetch(`${BASE}/public/catalog/transport?locale=ar`, { headers: { accept: 'application/json' } });
  const catalogBody = await catalog.json().catch(() => null);
  const row = (catalogBody?.data?.items ?? []).find((item) => item.id === driver.tripId);
  check('the ride itself carries the driver id the page reads', typeof row?.extras?.driverId === 'string' && row.extras.driverId === driver.profileId, JSON.stringify(row?.extras ?? {}).slice(0, 200));
} finally {
  await prisma.review.deleteMany({ where: { id: { in: made.reviews } } }).catch(() => {});
  await prisma.rideBooking.deleteMany({ where: { id: { in: made.bookings } } }).catch(() => {});
  await prisma.rideTrip.deleteMany({ where: { id: { in: made.trips } } }).catch(() => {});
  await prisma.vehicle.deleteMany({ where: { driverProfileId: { in: made.drivers } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.driverProfile.deleteMany({ where: { id: { in: made.drivers } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\ndriver reviews: ${passed} checks passed; the test rows are removed.`);
}
