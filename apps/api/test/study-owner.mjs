/**
 * A study place belongs to its provider: they see only their own, they can add
 * and edit one, another provider's place is not reachable, a new place is a
 * draft that only an admin can publish, and the price is a money string.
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
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`);
    process.exitCode = 1;
  }
};

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}
const call = (token, path, init = {}) =>
  fetch(`${BASE}${path}`, {
    ...init,
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.28', 'x-csrf-token': 'test-csrf', ...(init.headers ?? {}) },
  }).then(async (response) => ({ status: response.status, body: await response.json().catch(() => null) }));

const owners = [];
async function owner(label) {
  const user = await prisma.user.create({
    data: { email: `study-${label}-${randomUUID()}@example.invalid`, phone: `+2016${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: `صاحب ${label}`, role: 'PROPERTY_OWNER' },
    select: { id: true },
  });
  owners.push(user.id);
  return { id: user.id, token: await sessionFor(user.id) };
}

try {
  const one = await owner('one');
  const two = await owner('two');

  const empty = await call(one.token, '/provider/study-spots');
  check('a new owner starts with nothing', empty.status === 200 && empty.body?.data?.spots?.length === 0, JSON.stringify(empty.body).slice(0, 120));

  const created = await call(one.token, '/provider/study-spots', {
    method: 'POST',
    body: JSON.stringify({
      name: 'قاعة المذاكرة الجديدة',
      nameEn: 'The New Study Hall',
      category: 'STUDY_SPACE',
      area: 'El Geish',
      addressLine: 'El Geish Street, above the bakery',
      priceFrom: '25.00',
      amenities: ['wifi', 'quiet'],
      images: [],
    }),
  });
  check('a place is created', created.status === 201, JSON.stringify(created.body).slice(0, 200));
  const spotId = created.body?.data?.spot?.id;
  check('a new place is a draft', created.body?.data?.spot?.status === 'DRAFT', created.body?.data?.spot?.status);

  const mine = await call(one.token, '/provider/study-spots');
  check('the owner sees it', mine.body?.data?.spots?.length === 1, mine.body?.data?.spots?.length);
  check('the price comes back as money', mine.body?.data?.spots?.[0]?.priceFrom === '25.00', mine.body?.data?.spots?.[0]?.priceFrom);

  const otherList = await call(two.token, '/provider/study-spots');
  check("another provider's list is empty", otherList.body?.data?.spots?.length === 0, otherList.body?.data?.spots?.length);

  const foreign = await call(two.token, `/provider/study-spots/${spotId}`, { method: 'PATCH', body: JSON.stringify({ priceFrom: '5.00' }) });
  check("another provider cannot edit it", foreign.status === 404, `${foreign.status} ${JSON.stringify(foreign.body).slice(0, 100)}`);

  const edited = await call(one.token, `/provider/study-spots/${spotId}`, {
    method: 'PATCH',
    body: JSON.stringify({ priceFrom: '30.00', amenities: ['wifi', 'quiet', 'printing'], priceNote: 'per hour' }),
  });
  check('the owner edits price and features', edited.status === 200 && edited.body?.data?.spot?.priceFrom === '30.00', JSON.stringify(edited.body).slice(0, 160));
  check('the features are stored as codes', JSON.stringify(edited.body?.data?.spot?.amenities) === JSON.stringify(['wifi', 'quiet', 'printing']), JSON.stringify(edited.body?.data?.spot?.amenities));

  const student = await prisma.user.create({
    data: { email: `study-student-${randomUUID()}@example.invalid`, phone: `+2016${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب', role: 'STUDENT' },
    select: { id: true },
  });
  owners.push(student.id);
  const studentToken = await sessionFor(student.id);
  const refused = await call(studentToken, '/provider/study-spots');
  check('a student cannot open the provider list', refused.status === 403, refused.status);

  const audit = await prisma.auditLog.findFirst({ where: { entityId: spotId, action: 'STUDY_SPOT_UPDATED' }, orderBy: { createdAt: 'desc' } });
  check('the edit is in the audit log', Boolean(audit));

  const stillDraft = await prisma.studySpot.findUnique({ where: { id: spotId }, select: { status: true } });
  check('editing does not publish it', stillDraft?.status === 'DRAFT', stillDraft?.status);

  const badPrice = await call(one.token, `/provider/study-spots/${spotId}`, { method: 'PATCH', body: JSON.stringify({ priceFrom: 'twenty' }) });
  check('a price that is not a number is refused', badPrice.status === 422, badPrice.status);
} finally {
  for (const id of owners) {
    await prisma.studySpot.deleteMany({ where: { ownerId: id } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { actorId: id } }).catch(() => {});
    await prisma.userSession.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.user.delete({ where: { id } }).catch(() => {});
  }
  console.log(`\n${passed} checks passed; the test owners and their places are removed.`);
  await prisma.$disconnect();
}
