/**
 * The WhatsApp button and the viewing request on a housing page.
 *
 * Two rules the owner set (21 Dec 2026): the number the button uses is the one
 * the owner turned on himself — never the number collected during verification
 * — and a student can ask for an appointment to see a unit, not only to rent it.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ADMIN_EMAIL } from './admin-email.mjs';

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
async function call(token, path, method = 'GET', body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.31', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}
const publicGet = async (path) => {
  const response = await fetch(`${BASE}${path}`, { headers: { origin: ORIGIN } });
  return { status: response.status, body: await response.json().catch(() => null) };
};

const tag = randomUUID().slice(0, 8);
const made = { users: [], properties: [] };
const phone = () => `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;

try {
  const admin = await prisma.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
  const owner = (await prisma.user.create({
    data: { email: `hc-own-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب سكن', role: 'PROPERTY_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const student = (await prisma.user.create({
    data: { email: `hc-st-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  made.users.push(owner, student);
  await prisma.verificationRequest.create({ data: { userId: owner, role: 'PROPERTY_OWNER', status: 'VERIFIED', reviewedById: admin.id, decidedAt: new Date() } });
  const profile = await prisma.propertyOwnerProfile.create({ data: { userId: owner }, select: { id: true } });
  const unit = (await prisma.property.create({
    data: {
      ownerProfileId: profile.id,
      title: `وحدة واتساب ${tag}`,
      description: 'وحدة قريبة من الجامعة، أوضتين وحمام ومطبخ، والمياه والكهربا على المالك.',
      propertyType: 'FULL_APARTMENT',
      addressLine: 'شارع البحر، الدور الأول',
      area: 'CENTER',
      monthlyRent: '3000.00',
      rooms: 2,
      bathrooms: 1,
      furnishing: 'FURNISHED',
      status: 'AVAILABLE',
      publishedAt: new Date(Date.now() - 86400_000),
    },
    select: { id: true },
  })).id;
  made.properties.push(unit);

  const ownerToken = await sessionFor(owner);
  const studentToken = await sessionFor(student);

  /* The button has no number until the owner turns one on. */
  const before = await publicGet(`/public/catalog/housing/${unit}`);
  check('the listing is public', before.status === 200, String(before.status));
  check('no number is published before the owner turns one on', before.body?.data?.extras?.whatsapp === null, JSON.stringify(before.body?.data?.extras?.whatsapp));

  const noNumber = await call(ownerToken, '/provider/properties/contact', 'PUT', { whatsapp: null, visible: true });
  check('showing a number without one is refused', noNumber.status === 422, String(noNumber.status));

  const bad = await call(ownerToken, '/provider/properties/contact', 'PUT', { whatsapp: '0100 000 0000', visible: true });
  check('a number that is not an Egyptian mobile is refused', bad.status === 422, String(bad.status));

  const set = await call(ownerToken, '/provider/properties/contact', 'PUT', { whatsapp: '+201155500011', visible: true });
  check('the owner turns his number on', set.status === 200 && set.body?.data?.contact?.visible === true, JSON.stringify(set.body).slice(0, 160));

  const after = await publicGet(`/public/catalog/housing/${unit}`);
  check('the listing carries the number the owner turned on', after.body?.data?.extras?.whatsapp === '+201155500011', JSON.stringify(after.body?.data?.extras?.whatsapp));

  /* The number collected at verification is a different field and stays private. */
  const publicText = JSON.stringify(after.body);
  const ownerPhone = (await prisma.user.findUniqueOrThrow({ where: { id: owner }, select: { phone: true } })).phone;
  check('the account phone is not in the public response', !publicText.includes(ownerPhone), ownerPhone.slice(0, 6) + '…');

  const off = await call(ownerToken, '/provider/properties/contact', 'PUT', { whatsapp: '+201155500011', visible: false });
  check('the owner can turn it off again', off.status === 200 && off.body?.data?.contact?.visible === false, String(off.status));
  const hidden = await publicGet(`/public/catalog/housing/${unit}`);
  check('and the listing stops publishing it', hidden.body?.data?.extras?.whatsapp === null, JSON.stringify(hidden.body?.data?.extras?.whatsapp));

  const stranger = await call(studentToken, '/provider/properties/contact', 'PUT', { whatsapp: '+201155500022', visible: true });
  check('a student cannot set an owner number', stranger.status === 403, String(stranger.status));

  /* A viewing is a request with a time. */
  const when = new Date(Date.now() + 36 * 60 * 60 * 1000);
  const viewing = await call(studentToken, '/me/housing-requests', 'POST', { propertyId: unit, kind: 'VIEWING', viewingAt: when.toISOString(), contactPhone: phone() });
  check('a student asks for a viewing', viewing.status === 201, JSON.stringify(viewing.body).slice(0, 160));
  const stored = await prisma.housingRequest.findFirst({ where: { propertyId: unit, studentId: student }, select: { kind: true, viewingAt: true } });
  check('the request is stored as a viewing with its time', stored?.kind === 'VIEWING' && stored?.viewingAt !== null, JSON.stringify(stored));

  /* Asking to see a place and asking to take it are two questions. The open
     request check used to ignore the kind, so a viewing blocked the rental. */
  const rental = await call(studentToken, '/me/housing-requests', 'POST', {
    propertyId: unit, kind: 'RENT', preferredMoveIn: new Date(Date.now() + 86400_000).toISOString().slice(0, 10), contactPhone: phone(),
  });
  check('a rental request is not blocked by an open viewing', rental.status === 201 || rental.status === 200, JSON.stringify(rental.body).slice(0, 200));
  const secondViewing = await call(studentToken, '/me/housing-requests', 'POST', { propertyId: unit, kind: 'VIEWING', viewingAt: when.toISOString(), contactPhone: phone() });
  check('but a second viewing on the same unit is refused', secondViewing.status === 409, String(secondViewing.status));

  const noTime = await call(studentToken, '/me/housing-requests', 'POST', { propertyId: unit, kind: 'VIEWING', contactPhone: phone() });
  check('a viewing without a time is refused', noTime.status === 422, String(noTime.status));

  const past = await call(studentToken, '/me/housing-requests', 'POST', { propertyId: unit, kind: 'VIEWING', viewingAt: new Date(Date.now() - 3600_000).toISOString(), contactPhone: phone() });
  check('a viewing in the past is refused', past.status === 422, String(past.status));
} finally {
  const requestIds = (await prisma.housingRequest.findMany({ where: { propertyId: { in: made.properties } }, select: { id: true } })).map((r) => r.id);
  await prisma.housingRequestStatusEvent.deleteMany({ where: { requestId: { in: requestIds } } }).catch(() => {});
  await prisma.housingRequest.deleteMany({ where: { id: { in: requestIds } } }).catch(() => {});
  await prisma.propertyImage.deleteMany({ where: { propertyId: { in: made.properties } } }).catch(() => {});
  await prisma.property.deleteMany({ where: { id: { in: made.properties } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.propertyOwnerProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nhousing contact and viewings: ${passed} checks passed; the test rows are removed.`);
}
