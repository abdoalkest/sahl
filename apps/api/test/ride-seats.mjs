/**
 * Seats on a ride and the gates in front of every booking.
 *
 * Two things went wrong here (independent review, 20 Dec 2026):
 *   1. accepting a seat request read seatsBooked outside the transaction and
 *      added after it, so two requests accepted at the same moment both went
 *      through and a one-seat ride sold two seats;
 *   2. the catalog hid closed kitchens, unapproved cars and unpublished flats,
 *      but the booking itself only checked the row it was given, so an old link
 *      still worked.
 *
 * The test drives both: a real race on one seat, and one booking per gate.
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
      'x-forwarded-for': '198.51.100.26', 'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], trips: [], properties: [] };

const person = (role, extra = {}) => prisma.user.create({
  data: {
    email: `seats-${role.toLowerCase()}-${tag}-${Math.random().toString(36).slice(2, 7)}@example.invalid`,
    phone: phone(),
    passwordHash: 'x',
    fullName: `فحص ${role}`,
    role,
    status: 'ACTIVE',
    phoneVerifiedAt: new Date(),
    emailVerifiedAt: new Date(),
    ...extra,
  },
  select: { id: true },
});

try {
  /* ---------------------------------------------------------- the ride race */
  const driver = (await person('DRIVER')).id;
  const studentA = (await person('STUDENT')).id;
  const studentB = (await person('STUDENT')).id;
  made.users.push(driver, studentA, studentB);

  await prisma.verificationRequest.create({
    data: { userId: driver, role: 'DRIVER', status: 'VERIFIED', decidedAt: new Date() },
  });
  const profile = await prisma.driverProfile.create({ data: { userId: driver }, select: { id: true } });
  const car = await prisma.vehicle.create({
    data: { driverProfileId: profile.id, make: 'تويوتا', model: 'كورولا', plateNumber: `S${tag}`, photoUrl: 'https://example.invalid/car.png', seats: 4, status: 'VERIFIED' },
    select: { id: true },
  });
  const trip = await prisma.rideTrip.create({
    data: {
      driverProfileId: profile.id,
      vehicleId: car.id,
      originLabel: 'طنطا',
      destinationLabel: 'الإسكندرية',
      departAt: new Date(Date.now() + 5 * 60 * 60 * 1000),
      seatsTotal: 1,
      seatPrice: '50.00',
      status: 'PUBLISHED',
      publishedAt: new Date(),
    },
    select: { id: true },
  });
  made.trips.push(trip.id);

  const tokenDriver = await sessionFor(driver);
  const tokenA = await sessionFor(studentA);
  const tokenB = await sessionFor(studentB);

  const askA = await call(tokenA, '/me/ride-bookings', 'POST', { tripId: trip.id, seats: 1, contactPhone: phone() });
  const askB = await call(tokenB, '/me/ride-bookings', 'POST', { tripId: trip.id, seats: 1, contactPhone: phone() });
  check('two students ask for the one seat', askA.status === 201 && askB.status === 201, `${askA.status}/${askB.status}`);

  const bookingA = askA.body?.data?.booking?.id;
  const bookingB = askB.body?.data?.booking?.id;
  const [acceptA, acceptB] = await Promise.all([
    call(tokenDriver, `/provider/bookings/${bookingA}/decision`, 'POST', { decision: 'ACCEPT' }),
    call(tokenDriver, `/provider/bookings/${bookingB}/decision`, 'POST', { decision: 'ACCEPT' }),
  ]);
  const codes = [acceptA.status, acceptB.status].sort();
  check('only one of the two is accepted', codes[0] === 200 && codes[1] === 409, codes.join('/'));

  const after = await prisma.rideTrip.findUniqueOrThrow({ where: { id: trip.id }, select: { seatsBooked: true, seatsTotal: true } });
  check('the ride is not oversold', after.seatsBooked === 1 && after.seatsTotal === 1, JSON.stringify(after));

  const accepted = await prisma.rideBooking.count({ where: { tripId: trip.id, status: 'ACCEPTED' } });
  check('exactly one booking holds the seat', accepted === 1, String(accepted));

  /* ------------------------------------------------------- the ride gates */
  const badDriver = (await person('DRIVER')).id;
  const badStudent = (await person('STUDENT')).id;
  made.users.push(badDriver, badStudent);
  const badProfile = await prisma.driverProfile.create({ data: { userId: badDriver }, select: { id: true } });
  const pendingCar = await prisma.vehicle.create({
    data: { driverProfileId: badProfile.id, make: 'كيا', model: 'سيراتو', plateNumber: `P${tag}`, photoUrl: 'https://example.invalid/car.png', seats: 4, status: 'PENDING_REVIEW' },
    select: { id: true },
  });
  const pendingTrip = await prisma.rideTrip.create({
    data: {
      driverProfileId: badProfile.id,
      vehicleId: pendingCar.id,
      originLabel: 'طنطا',
      destinationLabel: 'القاهرة',
      departAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
      seatsTotal: 3,
      seatPrice: '40.00',
      status: 'PUBLISHED',
      publishedAt: new Date(),
    },
    select: { id: true },
  });
  made.trips.push(pendingTrip.id);
  const tokenBadStudent = await sessionFor(badStudent);
  const onPendingCar = await call(tokenBadStudent, '/me/ride-bookings', 'POST', {
    tripId: pendingTrip.id,
    seats: 1,
    contactPhone: phone(),
  });
  check('a car that is not approved takes no bookings', onPendingCar.status === 409, onPendingCar.status);

  /* A ride from a driver with no approval at all. */
  await prisma.vehicle.update({ where: { id: pendingCar.id }, data: { status: 'VERIFIED' } });
  const onUnapprovedDriver = await call(tokenBadStudent, '/me/ride-bookings', 'POST', {
    tripId: pendingTrip.id,
    seats: 1,
    contactPhone: phone(),
  });
  check('a driver who is not approved takes no bookings', onUnapprovedDriver.status === 409, onUnapprovedDriver.status);

  /* --------------------------------------------------------- the food gate */
  const owner = (await person('RESTAURANT_OWNER')).id;
  const studentC = (await person('STUDENT')).id;
  made.users.push(owner, studentC);
  const kitchen = await prisma.restaurant.create({
    data: {
      ownerId: owner,
      name: `مطبخ مرفوض ${tag}`,
      slug: `rejected-${tag}`,
      area: 'طنطا',
      addressLine: 'شارع الجيش',
      phone: phone(),
      businessType: 'RESTAURANT',
      verificationStatus: 'REJECTED',
      isActive: false,
    },
    select: { id: true },
  });
  const offer = await prisma.offer.create({
    data: {
      restaurantId: kitchen.id,
      title: `طبق ${tag}`,
      description: 'طبق للفحص',
      kind: 'FOOD',
      businessType: 'RESTAURANT',
      area: 'طنطا',
      price: '60.00',
      quantityAvailable: 10,
      preparationMinutes: 15,
      status: 'APPROVED',
      approvedAt: new Date(),
      approvedById: owner,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      pickupEnabled: true,
      deliveryEnabled: false,
    },
    select: { id: true },
  });
  const tokenC = await sessionFor(studentC);
  const badOrder = await call(tokenC, '/me/orders', 'POST', {
    offerId: offer.id,
    quantity: 1,
    fulfillmentType: 'PICKUP',
  });
  check('a rejected kitchen takes no orders', badOrder.status === 409, badOrder.status);

  /* ------------------------------------------------------ the housing gate */
  const landlord = (await person('PROPERTY_OWNER')).id;
  const studentD = (await person('STUDENT')).id;
  made.users.push(landlord, studentD);
  const ownerProfile = await prisma.propertyOwnerProfile.create({ data: { userId: landlord }, select: { id: true } });
  const flat = await prisma.property.create({
    data: {
      ownerProfileId: ownerProfile.id,
      title: `شقة ${tag}`,
      description: 'شقة للفحص',
      propertyType: 'FULL_APARTMENT',
      addressLine: 'شارع البحر',
      area: 'طنطا',
      monthlyRent: '2500.00',
      rooms: 2,
      furnishing: 'FURNISHED',
      amenities: [],
      status: 'AVAILABLE',
      publishedAt: null,
    },
    select: { id: true },
  });
  made.properties.push(flat.id);
  const tokenD = await sessionFor(studentD);
  const earlyRequest = await call(tokenD, '/me/housing-requests', 'POST', {
    propertyId: flat.id,
    contactPhone: phone(),
  });
  check('a unit that is not published takes no requests', earlyRequest.status === 404 || earlyRequest.status === 409, earlyRequest.status);
} finally {
  await prisma.housingRequest.deleteMany({ where: { propertyId: { in: made.properties } } });
  await prisma.property.deleteMany({ where: { id: { in: made.properties } } });
  await prisma.payment.deleteMany({ where: { rideBooking: { tripId: { in: made.trips } } } });
  await prisma.rideBookingStatusEvent.deleteMany({ where: { booking: { tripId: { in: made.trips } } } });
  await prisma.rideBooking.deleteMany({ where: { tripId: { in: made.trips } } });
  await prisma.rideTrip.deleteMany({ where: { id: { in: made.trips } } });
  await prisma.vehicle.deleteMany({ where: { driverProfile: { userId: { in: made.users } } } });
  await prisma.driverProfile.deleteMany({ where: { userId: { in: made.users } } });
  await prisma.propertyOwnerProfile.deleteMany({ where: { userId: { in: made.users } } });
  await prisma.orderItem.deleteMany({ where: { order: { restaurant: { ownerId: { in: made.users } } } } });
  await prisma.payment.deleteMany({ where: { order: { restaurant: { ownerId: { in: made.users } } } } });
  await prisma.order.deleteMany({ where: { restaurant: { ownerId: { in: made.users } } } });
  await prisma.offer.deleteMany({ where: { restaurant: { ownerId: { in: made.users } } } });
  await prisma.restaurant.deleteMany({ where: { ownerId: { in: made.users } } });
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } });
  await prisma.user.deleteMany({ where: { id: { in: made.users } } });
  await prisma.$disconnect();
  console.log(`\n${passed} checks passed; the test rows are removed.`);
}
