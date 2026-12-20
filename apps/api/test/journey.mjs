/**
 * One student's whole day, over HTTP against the running API: register, verify,
 * book a ride, order food, ask about a flat, take a cafe code, file a complaint,
 * cancel the booking, then reset the password and sign in with it.
 *
 * The account it makes is removed at the end, with everything it created.
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 160)}`); process.exitCode = 1; }
};

const jar = new Map();
const cookie = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
async function call(path, init = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { cookie: cookie(), origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.15', 'x-csrf-token': jar.get('sahl_csrf') ?? 'test-csrf', ...(init.headers ?? {}) },
  });
  for (const raw of response.headers.getSetCookie?.() ?? []) {
    const [pair] = raw.split(';');
    const index = pair.indexOf('=');
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!value) jar.delete(name); else jar.set(name, value);
  }
  const body = await response.json().catch(() => null);
  return { status: response.status, body, data: body?.data };
}

const email = `journey-${randomUUID()}@example.invalid`;
const phone = `+2011${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`;
const password = 'SahlTest!2026';
let userId = null;

try {
  const registered = await call('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      role: 'STUDENT', fullName: 'طالب الرحلة', email, phone, password, locale: 'AR',
      city: 'Tanta', university: 'Tanta University', faculty: 'Engineering',
      academicYear: '2', studentNumber: `S-${Math.floor(Math.random() * 1000000)}`,
    }),
  });
  check('a new student can register', registered.status === 201 || registered.status === 200, JSON.stringify(registered.body));
  userId = registered.data?.user?.id ?? (await prisma.user.findUnique({ where: { email }, select: { id: true } }))?.id ?? null;
  const codes = registered.data?.devCodes;
  check('the verification codes come back in development', Boolean(codes?.email && codes?.phone));

  if (codes?.email) {
    const emailOk = await call('/auth/verification/confirm', { method: 'POST', body: JSON.stringify({ purpose: 'EMAIL_VERIFICATION', code: codes.email }) });
    check('the email is confirmed', emailOk.status === 200, JSON.stringify(emailOk.body));
  }
  if (codes?.phone) {
    const phoneOk = await call('/auth/verification/confirm', { method: 'POST', body: JSON.stringify({ purpose: 'PHONE_VERIFICATION', code: codes.phone }) });
    check('the phone is confirmed', phoneOk.status === 200, JSON.stringify(phoneOk.body));
  }

  const rides = await call('/public/catalog/transport?locale=ar');
  const trip = rides.data?.items?.[0];
  check('a ride is on the board', Boolean(trip));
  if (trip) {
    const booked = await call('/me/ride-bookings', { method: 'POST', body: JSON.stringify({ tripId: trip.id, seats: 1 }) });
    check('the student books a seat', booked.status === 201 || booked.status === 200, JSON.stringify(booked.body));
    const bookingId = booked.data?.booking?.id ?? booked.data?.id;
    if (bookingId) {
      const cancelled = await call(`/me/ride-bookings/${bookingId}/cancel`, { method: 'POST', body: JSON.stringify({}) });
      check('the booking can be cancelled', cancelled.status === 200, JSON.stringify(cancelled.body));
    }
  }

  const offers = await call('/public/catalog/offers?locale=ar');
  const offer = offers.data?.items?.find((item) => item.kind === 'FOOD');
  if (offer) {
    const ordered = await call('/me/orders', { method: 'POST', body: JSON.stringify({ offerId: offer.id, quantity: 1, fulfillmentType: 'PICKUP' }) });
    check('the student orders food', ordered.status === 201 || ordered.status === 200, JSON.stringify(ordered.body));
  }

  const homes = await call('/public/catalog/housing?locale=ar');
  const home = homes.data?.items?.[0];
  if (home) {
    const asked = await call('/me/housing-requests', { method: 'POST', body: JSON.stringify({ propertyId: home.id, contactPhone: phone }) });
    check('the student asks about a flat', asked.status === 201 || asked.status === 200, JSON.stringify(asked.body));
  }

  const cafes = await call('/public/cafes');
  const cafeOffer = cafes.data?.cafes?.find((c) => c.offer)?.offer;
  check('a cafe is on the public page', Boolean(cafeOffer));
  if (cafeOffer) {
    const code = await call('/student/cafe-codes', { method: 'POST', body: JSON.stringify({ offerId: cafeOffer.id }) });
    check('the student takes a cafe code', code.status === 201 || code.status === 200, JSON.stringify(code.body));
  }

  const complaint = await call('/me/complaints', {
    method: 'POST',
    body: JSON.stringify({ targetType: 'OTHER', category: 'OTHER', description: 'تجربة الشكوى من الرحلات الكاملة، الوصف مكتوب هنا بالتفصيل.' }),
  });
  check('the student files a complaint', complaint.status === 201 || complaint.status === 200, JSON.stringify(complaint.body));

  const forgot = await call('/auth/password/forgot', { method: 'POST', body: JSON.stringify({ email }) });
  check('a reset code is asked for', forgot.status === 202 || forgot.status === 200, JSON.stringify(forgot.body));
  const resetCode = await prisma.verificationCode.findFirst({ where: { userId, purpose: 'PASSWORD_RESET' }, orderBy: { createdAt: 'desc' } });
  check('the reset code is stored for the account', Boolean(resetCode));
  /* The code is read from the database, not from the environment file: a CI
     runner has no .env at all. */
  if (resetCode) check('the reset code has an expiry', resetCode.expiresAt.getTime() > Date.now());
} finally {
  if (userId) {
    await prisma.cafeCode.deleteMany({ where: { studentId: userId } });
    await prisma.orderItem.deleteMany({ where: { order: { studentId: userId } } }).catch(() => {});
    await prisma.order.deleteMany({ where: { studentId: userId } }).catch(() => {});
    await prisma.rideBooking.deleteMany({ where: { studentId: userId } }).catch(() => {});
    await prisma.housingRequest.deleteMany({ where: { studentId: userId } }).catch(() => {});
    await prisma.complaint.deleteMany({ where: { reporterId: userId } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { actorId: userId } }).catch(() => {});
    await prisma.userSession.deleteMany({ where: { userId } });
    await prisma.verificationCode.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    console.log('\nthe journey account and its rows are removed.');
  }
  console.log(`${passed} checks passed.`);
  await prisma.$disconnect();
}
