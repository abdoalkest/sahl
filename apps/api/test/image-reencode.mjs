/**
 * A picture is decoded and written again before it is stored: what comes back
 * is a WebP this process produced, with no metadata behind it, at a size it
 * chose. The bytes-on-disk are the only thing that is kept.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import sharp from 'sharp';

const env = (() => { try { return readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { return ''; } })();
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
  await prisma.userSession.create({ data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' } });
  return token;
}
const upload = (token, bytes, mimeType, kind = 'PROPERTY') =>
  fetch(`${BASE}/provider/images?kind=${kind}`, {
    method: 'POST',
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': mimeType, 'x-forwarded-for': '198.51.100.71', 'x-csrf-token': 'test-csrf' },
    body: bytes,
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

const made = [];
try {
  const user = await prisma.user.create({
    data: { email: `reencode-${randomUUID()}@example.invalid`, phone: `+2016${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'فحص الصور', role: 'PROPERTY_OWNER' },
    select: { id: true },
  });
  made.push(user.id);
  const token = await sessionFor(user.id);

  /* A JPEG that really carries EXIF, so its removal is measurable. */
  const withExif = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#0E7357' } })
    .jpeg()
    .withMetadata({ exif: { IFD0: { ImageDescription: 'GPS 30.7865,31.0004' } } })
    .toBuffer();
  check('the test picture really carries EXIF', withExif.includes(Buffer.from('Exif')));

  const first = await upload(token, withExif, 'image/jpeg');
  check('a picture with EXIF is accepted', first.status === 201, JSON.stringify(first.body).slice(0, 140));
  const firstUrl = first.body?.data?.image?.url ?? '';
  check('and it is stored as WebP', first.body?.data?.image?.mimeType === 'image/webp', String(first.body?.data?.image?.mimeType));

  const back = await fetch(firstUrl);
  const backBytes = Buffer.from(await back.arrayBuffer());
  check('what comes back is WebP', back.headers.get('content-type')?.includes('image/webp') === true, String(back.headers.get('content-type')));
  check('the EXIF is gone', !backBytes.includes(Buffer.from('Exif')));
  check('and the location string is gone', !backBytes.includes(Buffer.from('30.7865')));

  /* A file that starts like a PNG and then stops being one. */
  const pngHeader = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const polyglot = Buffer.concat([pngHeader, Buffer.from('this is a payload pretending to be an image')]);
  const bad = await upload(token, polyglot, 'image/png');
  check('a polyglot is refused', bad.status === 422, `${bad.status} ${String(JSON.stringify(bad.body?.error ?? bad.body?.data ?? null)).slice(0, 120)}`);

  /* Six thousand pixels on a side: accepted, but stored at the ceiling. */
  const huge = await sharp({ create: { width: 6000, height: 6000, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const big = await upload(token, huge, 'image/png');
  check('a 6000x6000 picture is accepted', big.status === 201, `${big.status} ${String(JSON.stringify(big.body?.error ?? null)).slice(0, 120)}`);
  const bigBack = await fetch(big.body?.data?.image?.url ?? 'http://127.0.0.1:1/');
  const bigMeta = await sharp(Buffer.from(await bigBack.arrayBuffer())).metadata();
  check('and stored no wider than 4000', (bigMeta.width ?? 0) <= 4000 && (bigMeta.height ?? 0) <= 4000, `${bigMeta.width}x${bigMeta.height}`);

  const normal = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#eeeeee' } }).png().toBuffer();
  const ok = await upload(token, normal, 'image/png');
  check('an ordinary picture still works', ok.status === 201, String(ok.status));
} finally {
  await prisma.imageAsset.deleteMany({ where: { ownerId: { in: made } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nimage re-encode: ${passed} checks passed`);
}
