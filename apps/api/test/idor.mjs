/**
 * One person's record is not another person's to touch (audit 1.4 / 8):
 * every route that takes an id is asked for someone else's row.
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 180)}`); process.exitCode = 1; }
};

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}
async function post(token, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.12', 'x-csrf-token': 'test-csrf' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}
const refused = (r) => [403, 404].includes(r.status);

const made = { users: [], trips: [], bookings: [], properties: [], requests: [], codes: [], restaurants: [], offers: [], orders: [] };
const tag = randomUUID().slice(0, 8);

async function person(role, name) {
  const user = await prisma.user.create({
    data: { email: `${role.toLowerCase()}-${tag}-${made.users.length}@example.invalid`, phone: `+2013${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: name, role },
    select: { id: true },
  });
  made.users.push(user.id);
  return user.id;
}

try {
  const studentA = await person('STUDENT', 'طالب أ');
  const studentB = await person('STUDENT', 'طالب ب');
  const driverId = await person('DRIVER', 'سواق أ');
  const ownerId = await person('PROPERTY_OWNER', 'صاحب شقة');
  const shopOwner = await person('RESTAURANT_OWNER', 'صاحب كافيه');

  const profile = await prisma.driverProfile.create({ data: { userId: driverId, city: 'Tanta' }, select: { id: true } });
  const vehicle = await prisma.vehicle.create({ data: { driverProfileId: profile.id, make: 'Toyota', model: 'Hiace', year: 2018, plateNumber: `ن ص ${Math.floor(Math.random() * 9000 + 1000)}`, photoUrl: 'https://example.invalid/car.png', color: 'White', seats: 14 }, select: { id: true } });
  const trip = await prisma.rideTrip.create({
    data: { driverProfileId: profile.id, vehicleId: vehicle.id, originLabel: 'طنطا', destinationLabel: 'الجامعة', departAt: new Date(Date.now() + 5 * 3600_000), seatsTotal: 4, seatPrice: '20.00', status: 'PUBLISHED', publishedAt: new Date() },
    select: { id: true },
  });
  made.trips.push(trip.id);
  const booking = await prisma.rideBooking.create({
    data: { reference: `ID-${tag}`, tripId: trip.id, studentId: studentA, seats: 1, totalAmount: '20.00' },
    select: { id: true },
  });
  made.bookings.push(booking.id);

  const ownerProfile = await prisma.propertyOwnerProfile.create({ data: { userId: ownerId }, select: { id: true } });
  const property = await prisma.property.create({
    data: { ownerProfileId: ownerProfile.id, title: 'شقة اختبار', description: 'شقة', propertyType: 'FULL_APARTMENT', city: 'Tanta', area: 'البحر', addressLine: 'شارع 1', monthlyRent: '2000.00', rooms: 2, bathrooms: 1, furnishing: 'FURNISHED', amenities: [], status: 'AVAILABLE', publishedAt: new Date() },
    select: { id: true },
  });
  made.properties.push(property.id);
  const housing = await prisma.housingRequest.create({
    data: { reference: `IH-${tag}`, propertyId: property.id, studentId: studentA, contactPhone: '+201000000001' },
    select: { id: true },
  });
  made.requests.push(housing.id);

  const restaurant = await prisma.restaurant.create({
    data: { ownerId: shopOwner, slug: `shop-${tag}`, name: `كافيه ${tag}`, businessType: 'CAFE', isActive: true, city: 'Tanta', area: 'البحر', addressLine: 'شارع 2', phone: '+20403333336', description: 'كافيه' },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);
  const offer = await prisma.offer.create({
    data: { restaurant: { connect: { id: restaurant.id } }, businessType: 'CAFE', kind: 'FOOD', title: 'عرض', description: 'عرض', price: '30.00', startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 24 * 3600_000), status: 'APPROVED', approvedAt: new Date(), quantityAvailable: 5, preparationMinutes: 10, pickupEnabled: true },
    select: { id: true },
  });
  made.offers.push(offer.id);
  const order = await prisma.order.create({
    data: { reference: `IO-${tag}`, restaurantId: restaurant.id, studentId: studentA, fulfillmentType: 'PICKUP', subtotal: '30.00', total: '30.00', status: 'NEW' },
    select: { id: true },
  });
  made.orders.push(order.id);
  const code = await prisma.cafeCode.create({
    data: { code: `Z${tag.toUpperCase().slice(0, 7)}`, offerId: offer.id, studentId: studentA, expiresAt: new Date(Date.now() + 3600_000) },
    select: { id: true },
  });
  made.codes.push(code.id);

  const tokenA = await sessionFor(studentA);
  const tokenB = await sessionFor(studentB);

  const otherCancel = await post(tokenB, `/me/ride-bookings/${booking.id}/cancel`, {});
  check("another student cannot cancel someone's ride booking", refused(otherCancel), otherCancel.status);

  const otherWithdraw = await post(tokenB, `/me/housing-requests/${housing.id}/withdraw`, {});
  check("another student cannot withdraw someone's housing request", refused(otherWithdraw), otherWithdraw.status);

  const otherOrder = await post(tokenB, `/me/orders/${order.id}/cancel`, {});
  check("another student cannot cancel someone's order", refused(otherOrder), otherOrder.status);

  const otherCode = await post(tokenB, `/student/cafe-codes/${code.id}/cancel`, {});
  check("another student cannot cancel someone's cafe code", refused(otherCode), otherCode.status);

  const studentAsDriver = await post(tokenA, `/provider/bookings/${booking.id}/decision`, { decision: 'ACCEPT' });
  check('a student cannot answer a booking as a driver', refused(studentAsDriver), studentAsDriver.status);

  const studentAsOwner = await post(tokenA, `/provider/housing-requests/${housing.id}/decision`, { decision: 'ACCEPT' });
  check('a student cannot answer a housing request as an owner', refused(studentAsOwner), studentAsOwner.status);

  /* the owner of the row can still do it */
  const driverToken = await sessionFor(driverId);
  const own = await post(driverToken, `/provider/bookings/${booking.id}/decision`, { decision: 'ACCEPT' });
  check('the driver who owns the booking can still answer it', own.status === 200, own.status);
} finally {
  await prisma.rideBookingStatusEvent.deleteMany({ where: { bookingId: { in: made.bookings } } }).catch(() => {});
  await prisma.payment.deleteMany({ where: { rideBookingId: { in: made.bookings } } }).catch(() => {});
  await prisma.rideBooking.deleteMany({ where: { id: { in: made.bookings } } }).catch(() => {});
  await prisma.rideTrip.deleteMany({ where: { id: { in: made.trips } } }).catch(() => {});
  await prisma.vehicle.deleteMany({ where: { driverProfile: { userId: { in: made.users } } } }).catch(() => {});
  await prisma.driverProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.housingRequestStatusEvent.deleteMany({ where: { requestId: { in: made.requests } } }).catch(() => {});
  await prisma.housingRequest.deleteMany({ where: { id: { in: made.requests } } }).catch(() => {});
  await prisma.property.deleteMany({ where: { id: { in: made.properties } } }).catch(() => {});
  await prisma.propertyOwnerProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.orderItem.deleteMany({ where: { orderId: { in: made.orders } } }).catch(() => {});
  await prisma.orderStatusEvent.deleteMany({ where: { orderId: { in: made.orders } } }).catch(() => {});
  await prisma.order.deleteMany({ where: { id: { in: made.orders } } }).catch(() => {});
  await prisma.cafeCode.deleteMany({ where: { id: { in: made.codes } } }).catch(() => {});
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test rows are removed.`);
  await prisma.$disconnect();
}
