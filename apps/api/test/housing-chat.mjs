/**
 * The chat on a housing page: one thread per unit and student, the owner answers
 * in the same thread, and nobody else can read a word of it.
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
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.44', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], properties: [] };
const phone = () => `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
const student = async (label) => (await prisma.user.create({
  data: { email: `hchat-${label}-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: `طالب ${label}`, role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
  select: { id: true },
})).id;

try {
  const admin = await prisma.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
  const owner = (await prisma.user.create({
    data: { email: `hchat-own-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب سكن', role: 'PROPERTY_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const first = await student('a');
  const second = await student('b');
  made.users.push(owner, first, second);
  await prisma.verificationRequest.create({ data: { userId: owner, role: 'PROPERTY_OWNER', status: 'VERIFIED', reviewedById: admin.id, decidedAt: new Date() } });
  const profile = await prisma.propertyOwnerProfile.create({ data: { userId: owner }, select: { id: true } });
  const unit = (await prisma.property.create({
    data: {
      ownerProfileId: profile.id, title: `وحدة شات ${tag}`,
      description: 'وحدة قريبة من الجامعة، أوضتين وحمام ومطبخ، والمياه والكهربا على المالك.',
      propertyType: 'FULL_APARTMENT', addressLine: 'شارع البحر', area: 'CENTER', monthlyRent: '3000.00',
      rooms: 2, bathrooms: 1, furnishing: 'FURNISHED', status: 'AVAILABLE', publishedAt: new Date(Date.now() - 86400_000),
    },
    select: { id: true },
  })).id;
  made.properties.push(unit);

  const ownerToken = await sessionFor(owner);
  const firstToken = await sessionFor(first);
  const secondToken = await sessionFor(second);

  const started = await call(firstToken, '/me/housing-threads', 'POST', { propertyId: unit, body: 'الوحدة لسه متاحة؟' });
  check('a student starts a conversation about a unit', started.status === 201, JSON.stringify(started.body).slice(0, 160));
  const threadId = started.body?.data?.thread?.id;

  const again = await call(firstToken, '/me/housing-threads', 'POST', { propertyId: unit, body: 'وفيه نت؟' });
  check('coming back to the same unit continues the same thread', again.status === 201 && again.body?.data?.thread?.id === threadId, `${again.status} ${again.body?.data?.thread?.id}`);
  const count = await prisma.housingThread.count({ where: { propertyId: unit } });
  check('and there is still one thread', count === 1, count);

  const ownerList = await call(ownerToken, '/provider/housing-threads');
  check('the owner sees the conversation', ownerList.status === 200 && ownerList.body?.data?.threads?.length === 1, JSON.stringify(ownerList.body).slice(0, 140));

  const reply = await call(ownerToken, `/provider/housing-threads/${threadId}/messages`, 'POST', { body: 'أيوه متاحة، تحب تيجي تشوفها إمتى؟' });
  check('the owner answers in the same thread', reply.status === 201, JSON.stringify(reply.body).slice(0, 140));

  const read = await call(firstToken, `/me/housing-threads/${threadId}`);
  check('the student reads three messages', read.status === 200 && read.body?.data?.messages?.length === 3, JSON.stringify(read.body?.data?.messages?.length));
  const mineFlags = (read.body?.data?.messages ?? []).map((m) => m.mine);
  check('each message says which side wrote it', JSON.stringify(mineFlags) === JSON.stringify([true, true, false]), JSON.stringify(mineFlags));
  check('the owner name is what the student sees', Boolean(read.body?.data?.thread?.with?.name), JSON.stringify(read.body?.data?.thread?.with ?? {}));

  /* A draft unit is not a listing: no conversation about it, and no owner name. */
  const ownerProfileId = (await prisma.property.findUniqueOrThrow({ where: { id: unit }, select: { ownerProfileId: true } })).ownerProfileId;
  const draftUnit = await prisma.property.create({
    data: {
      ownerProfileId, title: `وحدة مسودة ${tag}`, description: 'مسودة للاختبار.', propertyType: 'FULL_APARTMENT',
      monthlyRent: '3000.00', city: 'Tanta', area: 'El Geish', addressLine: 'شارع', status: 'DRAFT',
      rooms: 2, bathrooms: 1, furnishing: 'UNFURNISHED',
    },
    select: { id: true },
  });
  made.properties.push(draftUnit.id);
  const draftThread = await call(firstToken, '/me/housing-threads', 'POST', { propertyId: draftUnit.id, body: 'سلام' });
  check('a draft unit cannot start a conversation', draftThread.status === 404, String(draftThread.status));

  /* Another student asking about the same unit gets their own thread and sees
     nothing of this one. */
  const other = await call(secondToken, '/me/housing-threads', 'POST', { propertyId: unit, body: 'أنا كمان مهتم' });
  check('another student gets their own thread', other.status === 201 && other.body?.data?.thread?.id !== threadId, String(other.status));
  const peek = await call(secondToken, `/me/housing-threads/${threadId}`);
  check('and cannot read the first conversation', peek.status === 404, String(peek.status));

  const strangerWrite = await call(secondToken, `/me/housing-threads/${threadId}/messages`, 'POST', { body: 'دخيل' });
  check('nor write into it', strangerWrite.status === 404, String(strangerWrite.status));

  const empty = await call(firstToken, `/me/housing-threads/${threadId}/messages`, 'POST', { body: '   ' });
  check('an empty message is refused', empty.status === 422, String(empty.status));

  const tooLong = await call(firstToken, `/me/housing-threads/${threadId}/messages`, 'POST', { body: 'ا'.repeat(1001) });
  check('a message over a thousand characters is refused', tooLong.status === 422, String(tooLong.status));

  const ownerOwn = await call(ownerToken, '/me/housing-threads', 'POST', { propertyId: unit, body: 'أنا صاحبها' });
  check('an owner cannot open a chat on his own unit', ownerOwn.status === 409 || ownerOwn.status === 403, String(ownerOwn.status));
  /* The message limit: a script cannot fill the owner's box. */
  let limited = 0;
  for (let index = 0; index < 24; index += 1) {
    const answer = await call(firstToken, `/me/housing-threads/${threadId}/messages`, 'POST', { body: `رسالة ${index}` });
    if (answer.status === 429) limited += 1;
  }
  check('the message limit stops a flood', limited > 0, String(limited));

} finally {
  const threads = await prisma.housingThread.findMany({ where: { propertyId: { in: made.properties } }, select: { id: true } });
  await prisma.housingMessage.deleteMany({ where: { threadId: { in: threads.map((t) => t.id) } } }).catch(() => {});
  await prisma.housingThread.deleteMany({ where: { id: { in: threads.map((t) => t.id) } } }).catch(() => {});
  await prisma.property.deleteMany({ where: { id: { in: made.properties } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.propertyOwnerProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nhousing chat: ${passed} checks passed; the test rows are removed.`);
}
