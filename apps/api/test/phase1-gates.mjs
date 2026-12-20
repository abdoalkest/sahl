/**
 * Three gates from the second review (20 Dec 2026).
 *
 *   SEC-16  replacing a verification document must remove the old bytes, not
 *           just relabel the row: the bytes live in the row, so a superseded
 *           document used to stay downloadable by its old id.
 *   SEC-10  hiding a listing is not publishing, so a suspended or unverified
 *           owner must still be able to take their own listing down.
 *   BUSINESS-01  an offer is orderable only inside its window: not before it
 *           starts, not after it ends.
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

const phone = () => `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;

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

async function call(token, path, method = 'GET', body, raw = null) {
  const headers = {
    cookie: `sahl_session=${token}; sahl_csrf=test-csrf`,
    origin: ORIGIN,
    'x-forwarded-for': '198.51.100.61',
    'x-csrf-token': 'test-csrf',
  };
  if (raw) headers['content-type'] = raw.type;
  else headers['content-type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    ...(raw ? { body: raw.bytes } : body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], requests: [], properties: [], restaurants: [], offers: [], orders: [], docs: [] };

async function person(role, extra = {}) {
  const user = await prisma.user.create({
    data: {
      email: `gate-${role.toLowerCase()}-${tag}-${made.users.length}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'فحص بوابة',
      role,
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      emailVerifiedAt: new Date(),
      ...extra,
    },
    select: { id: true },
  });
  made.users.push(user.id);
  return user.id;
}

try {
  /* ------------------------------------------- SEC-16: the old bytes are gone */
  {
    const owner = await person('PROPERTY_OWNER');
    const request = await prisma.verificationRequest.create({
      data: { userId: owner, role: 'PROPERTY_OWNER', status: 'NOT_SUBMITTED' },
      select: { id: true },
    });
    made.requests.push(request.id);
    const token = await sessionFor(owner);

    /* A tiny but real PNG, so the type check accepts it. */
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const first = await call(token, `/verification/requests/${request.id}/documents/NATIONAL_ID_FRONT`, 'PUT', null, {
      type: 'image/png',
      bytes: png,
    });
    check('a document uploads', first.status === 201, `${first.status} ${JSON.stringify(first.body).slice(0, 120)}`);
    const firstId = first.body?.data?.document?.id;

    const second = await call(token, `/verification/requests/${request.id}/documents/NATIONAL_ID_FRONT`, 'PUT', null, {
      type: 'image/png',
      bytes: png,
    });
    check('the same type uploads again', second.status === 201, String(second.status));
    const secondId = second.body?.data?.document?.id;

    const old = await prisma.verificationDocument.findUnique({ where: { id: firstId }, select: { status: true, data: true, sizeBytes: true } });
    check('the old document is marked superseded', old?.status === 'SUPERSEDED', JSON.stringify(old && { status: old.status }));
    check('the old bytes are gone from the row', old?.data === null, String(old?.data?.length ?? 'null'));
    check('the old size is cleared', old?.sizeBytes === 0, String(old?.sizeBytes));

    const fetchOld = await call(token, `/verification/documents/${firstId}`);
    check('the old document cannot be downloaded', fetchOld.status === 404, String(fetchOld.status));

    const fetchNew = await call(token, `/verification/documents/${secondId}`);
    check('the current document still downloads', fetchNew.status === 200, String(fetchNew.status));
  }

  /* ------------------------------- SEC-10: hiding never waits for a review */
  {
    const owner = await person('PROPERTY_OWNER');
    const profile = await prisma.propertyOwnerProfile.create({ data: { userId: owner }, select: { id: true } });
    const property = await prisma.property.create({
      data: {
        ownerProfileId: profile.id,
        title: 'شقة للإخفاء',
        description: 'شقة اختبار للإخفاء من الكتالوج',
        propertyType: 'FULL_APARTMENT',
        city: 'Tanta',
        area: 'البحر',
        addressLine: 'شارع 2',
        monthlyRent: '2500.00',
        rooms: 2,
        bathrooms: 1,
        furnishing: 'FURNISHED',
        amenities: [],
        status: 'AVAILABLE',
        publishedAt: new Date(Date.now() - 60_000),
      },
      select: { id: true },
    });
    made.properties.push(property.id);
    /* No verification request at all: this owner has not passed review. */
    const token = await sessionFor(owner);

    const hide = await call(token, `/provider/properties/${property.id}/visibility`, 'POST', { visible: false });
    check('an unverified owner can hide their own listing', hide.status === 200, `${hide.status} ${JSON.stringify(hide.body).slice(0, 120)}`);
    const afterHide = await prisma.property.findUniqueOrThrow({ where: { id: property.id }, select: { status: true } });
    check('the listing is off the catalogue', afterHide.status === 'UNAVAILABLE', afterHide.status);

    const show = await call(token, `/provider/properties/${property.id}/visibility`, 'POST', { visible: true });
    check('the same owner cannot put it back up', show.status === 403, `${show.status}`);
    const afterShow = await prisma.property.findUniqueOrThrow({ where: { id: property.id }, select: { status: true } });
    check('and it stays down', afterShow.status === 'UNAVAILABLE', afterShow.status);

    /* An owner whose verification was suspended can still go dark: the
       listing side must not depend on the review state at all. */
    const suspended = await person('PROPERTY_OWNER');
    const suspendedRequest = await prisma.verificationRequest.create({
      data: { userId: suspended, role: 'PROPERTY_OWNER', status: 'SUSPENDED', decidedAt: new Date() },
      select: { id: true },
    });
    made.requests.push(suspendedRequest.id);
    const suspendedProfile = await prisma.propertyOwnerProfile.create({ data: { userId: suspended }, select: { id: true } });
    const suspendedProperty = await prisma.property.create({
      data: {
        ownerProfileId: suspendedProfile.id,
        title: 'شقة موقوفة',
        description: 'شقة اختبار لصاحب موقوف',
        propertyType: 'FULL_APARTMENT',
        city: 'Tanta',
        area: 'البحر',
        addressLine: 'شارع 3',
        monthlyRent: '2000.00',
        rooms: 1,
        bathrooms: 1,
        furnishing: 'FURNISHED',
        amenities: [],
        status: 'AVAILABLE',
        publishedAt: new Date(Date.now() - 60_000),
      },
      select: { id: true },
    });
    made.properties.push(suspendedProperty.id);
    const suspendedToken = await sessionFor(suspended);
    const suspendedHide = await call(suspendedToken, `/provider/properties/${suspendedProperty.id}/visibility`, 'POST', { visible: false });
    check('an owner whose verification is suspended can still hide', suspendedHide.status === 200, `${suspendedHide.status}`);
  }

  /* -------------------------------- BUSINESS-01: an offer has a real window */
  {
    const student = await person('STUDENT');
    const owner = await person('RESTAURANT_OWNER');
    const restaurant = await prisma.restaurant.create({
      data: { ownerId: owner, name: `مطعم ${tag}`, slug: `gate-${tag}`, businessType: 'RESTAURANT', addressLine: 'شارع 1', area: 'البحر', city: 'Tanta', phone: '+201000000000', isActive: true, verificationStatus: 'VERIFIED', approvedAt: new Date() },
      select: { id: true },
    });
    made.restaurants.push(restaurant.id);

    const offerWith = async (startsAt, endsAt) => {
      const offer = await prisma.offer.create({
        data: {
          restaurantId: restaurant.id,
          businessType: 'RESTAURANT',
          kind: 'FOOD',
          title: `عرض ${tag}`,
          description: 'عرض اختبار للنافذة',
          price: '25.00',
          startsAt,
          endsAt,
          status: 'APPROVED',
          approvedAt: new Date(),
          quantityAvailable: 10,
          preparationMinutes: 10,
          pickupEnabled: true,
        },
        select: { id: true },
      });
      made.offers.push(offer.id);
      return offer.id;
    };

    const token = await sessionFor(student);

    const future = await offerWith(new Date(Date.now() + 24 * 3600_000), new Date(Date.now() + 48 * 3600_000));
    const tooEarly = await call(token, '/me/orders', 'POST', { offerId: future, quantity: 1, fulfillmentType: 'PICKUP' });
    check('an offer that has not started cannot be ordered', tooEarly.status === 409, `${tooEarly.status} ${JSON.stringify(tooEarly.body).slice(0, 120)}`);
    check('and the refusal says why', /not started/i.test(tooEarly.body?.error?.message ?? ''), JSON.stringify(tooEarly.body?.error));

    const past = await offerWith(new Date(Date.now() - 48 * 3600_000), new Date(Date.now() - 24 * 3600_000));
    const tooLate = await call(token, '/me/orders', 'POST', { offerId: past, quantity: 1, fulfillmentType: 'PICKUP' });
    check('an offer that has ended cannot be ordered', tooLate.status === 409, `${tooLate.status}`);
    check('and the refusal says it ended', /ended/i.test(tooLate.body?.error?.message ?? ''), JSON.stringify(tooLate.body?.error));

    const live = await offerWith(new Date(Date.now() - 3600_000), new Date(Date.now() + 24 * 3600_000));
    const ok = await call(token, '/me/orders', 'POST', { offerId: live, quantity: 1, fulfillmentType: 'PICKUP' });
    check('an offer inside its window can be ordered', ok.status === 201, `${ok.status} ${JSON.stringify(ok.body).slice(0, 140)}`);
    if (ok.body?.data?.order?.id) made.orders.push(ok.body.data.order.id);
  }
} finally {
  await prisma.orderItem.deleteMany({ where: { orderId: { in: made.orders } } }).catch(() => {});
  await prisma.order.deleteMany({ where: { id: { in: made.orders } } }).catch(() => {});
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.property.deleteMany({ where: { id: { in: made.properties } } }).catch(() => {});
  await prisma.verificationDocument.deleteMany({ where: { verificationRequestId: { in: made.requests } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { id: { in: made.requests } } }).catch(() => {});
  await prisma.propertyOwnerProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { ownerId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed`);
