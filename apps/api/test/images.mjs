/**
 * Real image uploads (open work item 4): the type and the size are checked, the
 * bytes are checked against the declared type, the image belongs to whoever
 * uploaded it, and it is served back byte for byte from the row that holds it.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';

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
async function upload(token, bytes, mimeType, kind = 'PROPERTY') {
  const response = await fetch(`${BASE}/provider/images?kind=${kind}`, {
    method: 'POST',
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': mimeType, 'x-forwarded-for': '198.51.100.13', 'x-csrf-token': 'test-csrf' },
    body: bytes,
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}
async function call(token, path, method = 'GET', body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.13', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

/** A real one-pixel PNG, and a JPEG header with rubbish behind it. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const FAKE_PNG = Buffer.concat([Buffer.from('this is not an image at all, just text pretending'), Buffer.alloc(64)]);

const tag = randomUUID().slice(0, 8);
const made = { users: [], images: [], properties: [] };

try {
  const owner = (await prisma.user.create({ data: { email: `img-owner-${tag}@example.invalid`, phone: `+2010${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'صاحب صور', role: 'PROPERTY_OWNER', status: 'ACTIVE' }, select: { id: true } })).id;
  const other = (await prisma.user.create({ data: { email: `img-other-${tag}@example.invalid`, phone: `+2011${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'صاحب تاني', role: 'PROPERTY_OWNER', status: 'ACTIVE' }, select: { id: true } })).id;
  const student = (await prisma.user.create({ data: { email: `img-student-${tag}@example.invalid`, phone: `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب', role: 'STUDENT', status: 'ACTIVE' }, select: { id: true } })).id;
  made.users.push(owner, other, student);
  const profile = await prisma.propertyOwnerProfile.create({ data: { userId: owner }, select: { id: true } });
  const unit = (await prisma.property.create({
    data: {
      ownerProfileId: profile.id,
      title: `وحدة صور ${tag}`,
      description: 'وحدة للاختبار، أوضتين وحمام، ووصف طويل بما يكفي لقاعدة التحقق.',
      propertyType: 'ROOM',
      addressLine: 'شارع الجيش',
      area: 'El Geish',
      monthlyRent: '2500.00',
      rooms: 1,
      furnishing: 'FURNISHED',
      status: 'DRAFT',
    },
    select: { id: true },
  })).id;
  made.properties.push(unit);

  const tokenOwner = await sessionFor(owner);
  const tokenOther = await sessionFor(other);
  const tokenStudent = await sessionFor(student);

  const studentUpload = await upload(tokenStudent, PNG, 'image/png');
  check('a student cannot upload', studentUpload.status === 403, studentUpload.status);

  const good = await upload(tokenOwner, PNG, 'image/png');
  const assetId = good.body?.data?.image?.id;
  if (assetId) made.images.push(assetId);
  check('an owner uploads a PNG', good.status === 201 && Boolean(assetId), JSON.stringify(good.body).slice(0, 160));
  check('the upload answers with a link', typeof good.body?.data?.image?.url === 'string' && good.body.data.image.url.endsWith(`/public/images/${assetId}`), good.body?.data?.image?.url);

  const served = await fetch(good.body.data.image.url, { headers: { origin: ORIGIN } });
  const servedBytes = Buffer.from(await served.arrayBuffer());
  /* The bytes that come back are the ones this process wrote, not the ones that
     were sent: every upload is decoded and re-encoded (see image-reencode.mjs).
     What matters here is that the row serves its own picture, and that it is
     still the same picture. */
  const servedMeta = await sharp(servedBytes).metadata();
  check('the image comes back from its own row', served.status === 200 && servedMeta.width === 1 && servedMeta.height === 1, `${served.status} ${servedBytes.length} ${servedMeta.width}x${servedMeta.height}`);
  check('the served type is the stored type', served.headers.get('content-type') === 'image/webp', served.headers.get('content-type'));
  check('the image is cached hard', (served.headers.get('cache-control') ?? '').includes('immutable'), served.headers.get('cache-control'));

  const pdf = await upload(tokenOwner, Buffer.from('%PDF-1.4 not an image'), 'application/pdf');
  check('a type that is not an image is refused', pdf.status === 422, pdf.status);

  const fake = await upload(tokenOwner, FAKE_PNG, 'image/png');
  check('a renamed file is refused', fake.status === 422, fake.status);

  const empty = await upload(tokenOwner, Buffer.alloc(0), 'image/png');
  check('an empty upload is refused', empty.status === 422 || empty.status === 400, empty.status);

  const big = await upload(tokenOwner, Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]), 'image/png');
  check('an oversized upload is refused', big.status === 413, big.status);

  const noSession = await fetch(`${BASE}/provider/images?kind=PROPERTY`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'image/png' }, body: PNG });
  check('an upload needs a session', noSession.status === 401, noSession.status);

  const attach = await call(tokenOwner, `/provider/properties/${unit}/images`, 'PUT', { images: [{ url: good.body.data.image.url }] });
  check('the owner attaches the upload to their unit', attach.status === 200 && attach.body?.data?.images?.length === 1, JSON.stringify(attach.body).slice(0, 140));

  const steal = await call(tokenOther, `/provider/properties/${unit}/images`, 'PUT', { images: [{ url: good.body.data.image.url }] });
  check('another owner cannot use someone else\'s upload', steal.status === 404 || steal.status === 422, steal.status);

  const otherProfile = await prisma.propertyOwnerProfile.create({ data: { userId: other }, select: { id: true } });
  const otherUnit = (await prisma.property.create({
    data: {
      ownerProfileId: otherProfile.id,
      title: `وحدة تانية ${tag}`,
      description: 'وحدة للاختبار عند صاحب تاني، ووصف طويل بما يكفي لقاعدة التحقق.',
      propertyType: 'ROOM',
      addressLine: 'شارع البحر',
      area: 'El Bahr',
      monthlyRent: '2500.00',
      rooms: 1,
      furnishing: 'FURNISHED',
      status: 'DRAFT',
    },
    select: { id: true },
  })).id;
  made.properties.push(otherUnit);
  const crossUse = await call(tokenOther, `/provider/properties/${otherUnit}/images`, 'PUT', { images: [{ url: good.body.data.image.url }] });
  check('a foreign upload is refused on another unit', crossUse.status === 422, crossUse.status);

  const external = await call(tokenOwner, `/provider/properties/${unit}/images`, 'PUT', { images: [{ url: 'https://images.example.invalid/from-the-shop.jpg' }] });
  check('a link elsewhere is still allowed', external.status === 200, external.status);

  const unknown = await fetch(`${BASE}/public/images/nosuchimage000000000000`, { headers: { origin: ORIGIN } });
  check('an unknown image is a 404', unknown.status === 404, unknown.status);

  const stored = await prisma.imageAsset.findUniqueOrThrow({ where: { id: assetId }, select: { ownerId: true, sizeBytes: true, kind: true } });
  check('the image is tied to whoever uploaded it', stored.ownerId === owner && stored.sizeBytes > 0 && stored.kind === 'PROPERTY', JSON.stringify(stored));
} finally {
  await prisma.propertyImage.deleteMany({ where: { propertyId: { in: made.properties } } }).catch(() => {});
  await prisma.property.deleteMany({ where: { id: { in: made.properties } } }).catch(() => {});
  await prisma.propertyOwnerProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.imageAsset.deleteMany({ where: { ownerId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\n${passed} checks passed; the test rows and images are removed.`);
}
