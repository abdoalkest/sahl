// Photographs for the three demo flats this walkthrough created. Only rows this
// script created are touched: property_images gets one row per flat, and
// re-running it is a no-op because (propertyId, position) is unique.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const env = Object.fromEntries(
  readFileSync(new URL('../apps/api/.env', import.meta.url), 'utf8')
    .split('\n').map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]; }),
);
const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });

const PHOTOS = [
  { url: '/img/home/room-calm.jpg', alt: 'أوضة فاضية بنور النهار على أرض خشب' },
  { url: '/img/home/arch-calm.jpg', alt: 'شقة فاضية بشبابيك كبيرة ونور طبيعي' },
  { url: '/img/home/desk-calm.jpg', alt: 'مكتب خشب جنب شباك بنور طبيعي' },
];

const properties = await prisma.property.findMany({
  where: { title: { contains: 'شقة بغرفتين قريبة من الجامعة' } },
  orderBy: { id: 'asc' },
  select: { id: true, title: true },
});
console.log('flats', properties.length);

for (const [index, property] of properties.entries()) {
  const photo = PHOTOS[index % PHOTOS.length];
  await prisma.propertyImage.upsert({
    where: { propertyId_position: { propertyId: property.id, position: 0 } },
    update: {},
    create: { propertyId: property.id, url: photo.url, alt: photo.alt, position: 0 },
  });
  console.log('image', property.id, photo.url);
}

const counts = await prisma.propertyImage.groupBy({ by: ['propertyId'], _count: { _all: true } });
console.log('rows', JSON.stringify(counts));
await prisma.$disconnect();
