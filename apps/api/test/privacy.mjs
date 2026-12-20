/**
 * What the account holder is owed (review, 20 Dec 2026 — PRIVACY-01/02/03).
 *
 *   PRIVACY-02  closing an account erases the person: the email and the phone
 *               find nothing afterwards, the documents are gone, the sessions
 *               are gone, and the order that has to stay points at a row that
 *               no longer says who it was.
 *   PRIVACY-01  the export carries the audit trail and the documents by name,
 *               type and size, not a summary that leaves them out.
 *   PRIVACY-03  the retention policy has a script that reports before it acts.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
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

async function sessionFor(userId, csrf = 'test-csrf') {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 3600_000),
      ipAddress: '127.0.0.1',
      csrfToken: csrf,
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
      'x-forwarded-for': '198.51.100.95',
      'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], requests: [], restaurants: [], offers: [], orders: [] };

try {
  /* ------------------------------------------------ an account with everything */
  const owner = await prisma.user.create({
    data: {
      email: `privacy-owner-${tag}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'صاحب مطعم للخصوصية',
      role: 'RESTAURANT_OWNER',
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      emailVerifiedAt: new Date(),
    },
    select: { id: true, email: true, phone: true },
  });
  made.users.push(owner.id);
  const restaurant = await prisma.restaurant.create({
    data: {
      ownerId: owner.id,
      name: `مطعم ${tag}`,
      slug: `privacy-${tag}`,
      businessType: 'RESTAURANT',
      addressLine: 'شارع 1',
      area: 'البحر',
      city: 'Tanta',
      phone: '+201000000000',
      isActive: true,
      verificationStatus: 'VERIFIED',
      approvedAt: new Date(),
    },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);

  const student = await prisma.user.create({
    data: {
      email: `privacy-student-${tag}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'طالب للخصوصية',
      role: 'STUDENT',
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      emailVerifiedAt: new Date(),
    },
    select: { id: true, email: true, phone: true },
  });
  made.users.push(student.id);
  const studentProfile = await prisma.studentProfile.create({
    data: {
      userId: student.id,
      university: 'Tanta University',
      faculty: 'Engineering',
      academicYear: '2',
      studentNumber: `SN-${tag}`,
      avatarUrl: 'https://example.invalid/avatar.png',
      city: 'Tanta',
    },
    select: { id: true },
  });

  /* A verification document with real bytes, so its deletion is visible. */
  const request = await prisma.verificationRequest.create({
    data: { userId: student.id, role: 'STUDENT', status: 'PENDING_REVIEW', submittedAt: new Date() },
    select: { id: true },
  });
  made.requests.push(request.id);
  const document = await prisma.verificationDocument.create({
    data: {
      verificationRequestId: request.id,
      type: 'NATIONAL_ID_FRONT',
      fileKey: `doc-${tag}`,
      data: new Uint8Array([1, 2, 3, 4]),
      mimeType: 'image/png',
      sizeBytes: 4,
      status: 'UPLOADED',
    },
    select: { id: true },
  });

  await prisma.notification.create({
    data: { userId: student.id, type: 'ACCOUNT', titleAr: 'إشعار', titleEn: 'Notice', bodyAr: 'نص', bodyEn: 'body' },
  });
  await prisma.favorite.create({ data: { userId: student.id, targetType: 'OFFER', targetId: restaurant.id } });
  await prisma.imageAsset.create({ data: { ownerId: student.id, kind: 'avatar', mimeType: 'image/png', sizeBytes: 4, data: new Uint8Array([1, 2, 3, 4]) } });

  /* An order that has to survive as a financial record. */
  const offer = await prisma.offer.create({
    data: {
      restaurantId: restaurant.id,
      businessType: 'RESTAURANT',
      kind: 'FOOD',
      title: `عرض ${tag}`,
      description: 'عرض اختبار للخصوصية',
      price: '30.00',
      startsAt: new Date(Date.now() - 3600_000),
      endsAt: new Date(Date.now() + 24 * 3600_000),
      status: 'APPROVED',
      approvedAt: new Date(),
      quantityAvailable: 10,
      preparationMinutes: 10,
      pickupEnabled: true,
    },
    select: { id: true },
  });
  made.offers.push(offer.id);
  const order = await prisma.order.create({
    data: {
      reference: `PR-${tag}`,
      restaurantId: restaurant.id,
      studentId: student.id,
      fulfillmentType: 'PICKUP',
      subtotal: '30.00',
      total: '30.00',
      status: 'COMPLETED',
    },
    select: { id: true, reference: true },
  });
  made.orders.push(order.id);

  const token = await sessionFor(student.id);

  /* ---------------------------------------------------- PRIVACY-01: the export */
  const exported = await call(token, '/me/data-export');
  check('the export answers', exported.status === 200, String(exported.status));
  const data = exported.body?.data ?? {};
  check('the export carries the audit trail', Array.isArray(data.auditTrail), typeof data.auditTrail);
  check('the export lists the documents by name and type', Array.isArray(data.documents) && data.documents.length === 1, JSON.stringify(data.documents)?.slice(0, 120));
  const exportedDoc = data.documents?.[0] ?? {};
  check('a document has a name', typeof exportedDoc.name === 'string' && exportedDoc.name.includes('NATIONAL_ID_FRONT'), String(exportedDoc.name));
  check('a document has its type and size', exportedDoc.type === 'NATIONAL_ID_FRONT' && exportedDoc.sizeBytes === 4, JSON.stringify(exportedDoc).slice(0, 120));
  check('the export carries the notifications', Array.isArray(data.notifications) && data.notifications.length === 1, String(data.notifications?.length));
  check('the export carries the order', Array.isArray(data.orders) && data.orders.length === 1, String(data.orders?.length));

  /* ------------------------------------------------ PRIVACY-02: closing the door */
  const closed = await call(token, '/me/delete', 'POST', { confirm: 'DELETE' });
  check('the account closes', closed.status === 200, `${closed.status} ${JSON.stringify(closed.body).slice(0, 120)}`);
  check('the answer says what was erased', closed.body?.data?.account?.erased?.documents === 1, JSON.stringify(closed.body?.data?.account?.erased));

  const byEmail = await prisma.user.findUnique({ where: { email: student.email } }).catch(() => null);
  check('the old email finds nothing', byEmail === null, byEmail?.email);

  const erased = await prisma.user.findUniqueOrThrow({ where: { id: student.id }, select: { email: true, phone: true, fullName: true, fullNameEn: true, status: true, passwordHash: true } });
  check('the email is replaced', erased.email !== student.email && erased.email.endsWith('@deleted.invalid'), erased.email);
  check('the phone is replaced', erased.phone !== student.phone, erased.phone);
  check('the name is replaced', erased.fullName !== 'طالب للخصوصية' && erased.fullNameEn === 'Closed account', `${erased.fullName} / ${erased.fullNameEn}`);
  check('the password is gone', !erased.passwordHash.startsWith('x'), erased.passwordHash.slice(0, 8));
  check('the account is marked closed', erased.status === 'DEACTIVATED', erased.status);

  const foundByPhone = await prisma.user.findFirst({ where: { phone: student.phone }, select: { id: true } });
  check('searching the old phone finds nothing', foundByPhone === null, foundByPhone?.id);

  const profile = await prisma.studentProfile.findUniqueOrThrow({ where: { id: studentProfile.id }, select: { avatarUrl: true, city: true, studentNumber: true } });
  check('the avatar is cleared', profile.avatarUrl === null, String(profile.avatarUrl));
  check('the student number is replaced', profile.studentNumber.startsWith('closed-'), profile.studentNumber);

  const documentsLeft = await prisma.verificationDocument.count({ where: { verificationRequestId: request.id } });
  check('the documents are deleted', documentsLeft === 0, String(documentsLeft));

  const sessionsLeft = await prisma.userSession.count({ where: { userId: student.id } });
  check('the sessions are deleted', sessionsLeft === 0, String(sessionsLeft));

  const notificationsLeft = await prisma.notification.count({ where: { userId: student.id } });
  check('the notifications are deleted', notificationsLeft === 0, String(notificationsLeft));

  const favoritesLeft = await prisma.favorite.count({ where: { userId: student.id } });
  check('the favourites are deleted', favoritesLeft === 0, String(favoritesLeft));

  const imagesLeft = await prisma.imageAsset.count({ where: { ownerId: student.id } });
  check('the pictures are deleted', imagesLeft === 0, String(imagesLeft));

  const orderAfter = await prisma.order.findUnique({ where: { id: order.id }, select: { reference: true, studentId: true, total: true } });
  check('the order stays', orderAfter !== null && orderAfter.reference === order.reference, JSON.stringify(orderAfter));
  check('and it points at the anonymous row', orderAfter?.studentId === student.id, orderAfter?.studentId);
  const holder = await prisma.user.findUnique({ where: { id: orderAfter.studentId }, select: { fullName: true, email: true } });
  check('the reference says nothing about the person', holder?.fullName === 'حساب مغلق' && holder?.email.endsWith('@deleted.invalid'), JSON.stringify(holder));

  /* ------------------------------------- PRIVACY-03: the retention script runs */
  const report = execFileSync(process.execPath, ['scripts/retention.mjs'], { encoding: 'utf8' });
  check('the retention script reports', /rows in total/.test(report), report.slice(0, 120));
  check('it names the tables it never deletes', /Never deleted/.test(report) && /orders and their items/.test(report), report.slice(-120));
  check('it does not delete without --apply', /reporting only/.test(report), report.slice(0, 80));
} finally {
  await prisma.order.deleteMany({ where: { id: { in: made.orders } } }).catch(() => {});
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.verificationDocument.deleteMany({ where: { verificationRequestId: { in: made.requests } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { id: { in: made.requests } } }).catch(() => {});
  await prisma.studentProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.favorite.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.imageAsset.deleteMany({ where: { ownerId: { in: made.users } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed`);
