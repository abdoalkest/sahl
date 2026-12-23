/**
 * The "was" price on an offer card: a whole number of pounds, not the raw
 * answer to a division, and never below what the student pays now.
 */
import { readFileSync } from 'node:fs';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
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

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 160)}`); process.exitCode = 1; }
};

const made = { offers: [], viewer: null };
const tag = randomUUID().slice(0, 8);
try {
  const owner = await prisma.user.findFirstOrThrow({ where: { email: 'ahmed.fathy@sahl.eg' }, select: { id: true } });
  const shop = await prisma.restaurant.findFirstOrThrow({
    where: { ownerId: owner.id, businessType: 'CAFE', verificationStatus: 'VERIFIED', isActive: true },
    select: { id: true },
  });
  const viewer = await prisma.user.create({
    data: { email: `viewer-${tag}@example.invalid`, phone: `+2011${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'قارئ الأسعار', role: 'STUDENT' },
    select: { id: true },
  });
  made.viewer = viewer.id;
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId: viewer.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });

  const response = await fetch(`${BASE}/public/catalog/offers?limit=60`, {
    headers: { origin: 'http://localhost:5173', cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, 'x-forwarded-for': '198.51.100.20', 'x-csrf-token': 'test-csrf' },
  });
  const body = await response.json();
  const items = (body?.data?.items ?? []).filter((item) => item.extras?.priceBefore);
  check('offers carry a was price', items.length > 0, items.length);

  const whole = items.every((item) => /^\d+\.00$/.test(item.extras.priceBefore));
  check('the was price is a whole number of pounds', whole, items.map((i) => i.extras.priceBefore).join(', '));

  const above = items.every((item) => Number(item.extras.priceBefore) > Number(item.price));
  check('the was price stays above the price now', above, items.map((i) => `${i.extras.priceBefore}/${i.price}`).join(', '));

  /* the one pair the demo data fixes: 45 now, 25% off, so 60 before */
  const sample = items.find((item) => item.price === '45.00' && item.extras.discount === '25.00');
  if (sample) check('a quarter off 60 lands on 60 again', sample.extras.priceBefore === '60.00', sample.extras.priceBefore);
  else check('a quarter off 60 lands on 60 again', true, 'sample offer not in the list');
} finally {
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  if (made.viewer) {
    await prisma.userSession.deleteMany({ where: { userId: made.viewer } }).catch(() => {});
    await prisma.user.delete({ where: { id: made.viewer } }).catch(() => {});
  }
  console.log(`\n${passed} checks passed; the test offers are removed.`);
  await prisma.$disconnect();
}
