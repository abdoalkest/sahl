/**
 * The owner's side of a housing listing (open work item 3): edit the unit,
 * attach its photos, and take it out of the catalogue. The listing belongs to
 * one owner, so another owner's id has to read as missing.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ADMIN_EMAIL } from './admin-email.mjs';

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
async function call(token, path, method = 'GET', body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.10', 'x-csrf-token': 'test-csrf' },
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

try {
  const verified = await prisma.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
  const ownerA = (await prisma.user.create({ data: { email: `hown-a-${tag}@example.invalid`, phone: `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'صاحب سكن أ', role: 'PROPERTY_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  const ownerB = (await prisma.user.create({ data: { email: `hown-b-${tag}@example.invalid`, phone: `+2010${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'صاحب سكن ب', role: 'PROPERTY_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  const student = (await prisma.user.create({ data: { email: `hown-s-${tag}@example.invalid`, phone: `+2011${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب', role: 'STUDENT', status: 'ACTIVE' }, select: { id: true } })).id;
  made.users.push(ownerA, ownerB, student);
  for (const id of [ownerA, ownerB]) {
    await prisma.verificationRequest.create({ data: { userId: id, role: 'PROPERTY_OWNER', status: 'VERIFIED', reviewedById: verified.id, decidedAt: new Date() } });
  }
  const profileA = await prisma.propertyOwnerProfile.create({ data: { userId: ownerA }, select: { id: true } });
  const profileB = await prisma.propertyOwnerProfile.create({ data: { userId: ownerB }, select: { id: true } });
  const unit = async (profileId, title) =>
    (await prisma.property.create({
      data: {
        ownerProfileId: profileId,
        title,
        description: 'وحدة قريبة من الجامعة، أوضتين وحمام، ومطبخ مشترك، والمياه والكهربا على المالك.',
        propertyType: 'FULL_APARTMENT',
        addressLine: 'شارع سعيد، الدور التاني',
        area: 'CENTER',
        monthlyRent: '3500.00',
        rooms: 2,
        bathrooms: 1,
        furnishing: 'FURNISHED',
        status: 'AVAILABLE',
        publishedAt: new Date(Date.now() - 86400_000),
      },
      select: { id: true },
    })).id;
  const mine = await unit(profileA.id, `وحدة أ ${tag} للطلبة`);
  const theirs = await unit(profileB.id, `وحدة ب ${tag} للطلبة`);
  made.properties.push(mine, theirs);

  const tokenA = await sessionFor(ownerA);
  const tokenB = await sessionFor(ownerB);
  const tokenStudent = await sessionFor(student);

  const studentEdit = await call(tokenStudent, `/provider/properties/${mine}`, 'PATCH', { title: 'عنوان من طالب' });
  check('a student cannot edit a unit', studentEdit.status === 403, studentEdit.status);

  const stranger = await call(tokenB, `/provider/properties/${mine}`, 'PATCH', { title: 'عنوان مش بتاعي' });
  check('owner B cannot edit owner A unit', stranger.status === 404, stranger.status);
  const stillMine = await prisma.property.findUniqueOrThrow({ where: { id: mine }, select: { title: true } });
  check('the unit kept its title', stillMine.title === `وحدة أ ${tag} للطلبة`, stillMine.title);

  const edited = await call(tokenA, `/provider/properties/${mine}`, 'PATCH', {
    title: `وحدة أ ${tag} بعد التعديل`,
    monthlyRent: '3750.00',
    rooms: 3,
    amenities: ['واي فاي', 'غسالة'],
    nearUniversity: true,
  });
  check('the owner edits the unit', edited.status === 200 && edited.body?.data?.property?.monthlyRent === '3750.00', JSON.stringify(edited.body).slice(0, 160));
  const afterEdit = await prisma.property.findUniqueOrThrow({ where: { id: mine }, select: { rooms: true, amenities: true } });
  check('the edit reached the database', afterEdit.rooms === 3 && afterEdit.amenities.includes('غسالة'), JSON.stringify(afterEdit));

  const badRent = await call(tokenA, `/provider/properties/${mine}`, 'PATCH', { monthlyRent: '3500,00' });
  check('a malformed rent is refused', badRent.status === 422, badRent.status);

  const photos = await call(tokenA, `/provider/properties/${mine}/images`, 'PUT', {
    images: [{ url: 'https://images.example.invalid/unit-1.jpg' }, { url: 'https://images.example.invalid/unit-2.jpg' }],
  });
  check('photos are attached in order', photos.status === 200 && photos.body?.data?.images?.length === 2 && photos.body.data.images[1].position === 1, JSON.stringify(photos.body).slice(0, 160));

  const fewer = await call(tokenA, `/provider/properties/${mine}/images`, 'PUT', { images: [{ url: 'https://images.example.invalid/unit-1.jpg' }] });
  check('the photo list can be shortened', fewer.status === 200 && fewer.body?.data?.images?.length === 1, JSON.stringify(fewer.body).slice(0, 120));
  const strangerPhotos = await call(tokenB, `/provider/properties/${mine}/images`, 'PUT', { images: [] });
  check('owner B cannot change owner A photos', strangerPhotos.status === 404, strangerPhotos.status);
  const kept = await prisma.propertyImage.count({ where: { propertyId: mine } });
  check('the photos are still there after the stranger tried', kept === 1, kept);

  const liveBefore = await publicGet(`/public/catalog/housing/${mine}`);
  check('a published unit shows in the catalogue', liveBefore.status === 200 && liveBefore.body?.data?.id === mine, JSON.stringify(liveBefore.body).slice(0, 140));

  const hidden = await call(tokenA, `/provider/properties/${mine}/visibility`, 'POST', { visible: false });
  check('the owner hides the unit', hidden.status === 200 && hidden.body?.data?.property?.status === 'UNAVAILABLE', JSON.stringify(hidden.body).slice(0, 140));
  const liveAfter = await publicGet(`/public/catalog/housing/${mine}`);
  check('a hidden unit leaves the catalogue at once', liveAfter.status === 404, liveAfter.status);
  const listAfter = await publicGet('/public/catalog/housing?limit=50');
  const titles = (listAfter.body?.data?.items ?? []).map((item) => item.id);
  check('and it is gone from the list too', !titles.includes(mine), titles.slice(0, 5).join(','));

  const strangerHide = await call(tokenB, `/provider/properties/${mine}/visibility`, 'POST', { visible: true });
  check('owner B cannot put owner A unit back', strangerHide.status === 404, strangerHide.status);

  const shown = await call(tokenA, `/provider/properties/${mine}/visibility`, 'POST', { visible: true });
  check('the owner puts it back', shown.status === 200 && shown.body?.data?.property?.status === 'AVAILABLE', JSON.stringify(shown.body).slice(0, 140));
  const liveAgain = await publicGet(`/public/catalog/housing/${mine}`);
  check('and it is back in the catalogue', liveAgain.status === 200 && liveAgain.body?.data?.id === mine, liveAgain.status);

  const draft = await prisma.property.create({
    data: {
      ownerProfileId: profileA.id,
      title: `وحدة مسودة ${tag}`,
      description: 'وحدة لسه مسودة، مش منشورة، وعشان كده مش المفروض تظهر للطلبة خالص.',
      propertyType: 'ROOM',
      addressLine: 'شارع البحر',
      area: 'CENTER',
      monthlyRent: '2000.00',
      rooms: 1,
      furnishing: 'SEMI_FURNISHED',
      status: 'DRAFT',
    },
    select: { id: true },
  });
  made.properties.push(draft.id);
  const draftShow = await call(tokenA, `/provider/properties/${draft.id}/visibility`, 'POST', { visible: true });
  check('a draft cannot skip the review', draftShow.status === 422, draftShow.status);

  const dashboard = await call(tokenA, '/provider/dashboard/property');
  const row = (dashboard.body?.data?.properties ?? []).find((item) => item.id === mine);
  check('the owner page carries what the editor needs', row?.rooms === 3 && row?.images?.length === 1 && row?.published === true, JSON.stringify(row).slice(0, 180));
} finally {
  await prisma.propertyImage.deleteMany({ where: { propertyId: { in: made.properties } } }).catch(() => {});
  await prisma.property.deleteMany({ where: { id: { in: made.properties } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.propertyOwnerProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\n${passed} checks passed; the test rows are removed.`);
}
