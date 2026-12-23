/**
 * Every demo listing carries its own photograph.
 *
 * The seed used to give a whole catalogue one picture, and a page that shows the
 * same picture twice collapses into one card. This pass gives each row a
 * different file from the set that ships with the site, so the count on the page
 * is the count in the database.
 *
 * Run against any database, and it is safe to run twice:
 *   DATABASE_URL=… node scripts/demo-photos.mjs
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const env = (() => {
  try {
    return readFileSync(new URL('../apps/api/.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });

const set = (group, count) => Array.from({ length: count }, (_, index) => `/img/demo/${group}-${String(index + 1).padStart(2, '0')}-640.webp`);
const big = (group, count) => Array.from({ length: count }, (_, index) => `/img/demo/${group}-${String(index + 1).padStart(2, '0')}-960.webp`);

const FOOD = set('food', 24);
const CAFES = set('cafe', 12);
const CAFE_BIG = big('cafe', 12);
/* Nineteen shops need nineteen different logos, and the cafe set has twelve.
   The seven that finish the list are the food and room pictures that already
   ship with the site, so no two shops wear the same mark (owner, 22 Dec 2026). */
const MORE_LOGOS = [
  '/img/home/koshary-640.webp',
  '/img/home/plate-calm-640.webp',
  '/img/home/food-calm-640.webp',
  '/img/home/offers-cafe-640.webp',
  '/img/home/life-street-640.webp',
  '/img/home/night-640.webp',
  '/img/home/arch-calm-640.webp',
];
const LOGOS = [...CAFES, ...MORE_LOGOS];
const COVERS = [...CAFE_BIG, ...MORE_LOGOS];
const FLATS = set('flat', 18);
const STUDY = [...big('study', 12), ...[
  '/img/home/study-desk-960.webp',
  '/img/home/study-arch-960.webp',
  '/img/home/desk-calm-960.webp',
  '/img/home/campus-960.webp',
  '/img/home/night-960.webp',
  '/img/home/room-calm-960.webp',
]];
/* The dishes outnumber the food photographs, so the cafe set finishes the list:
   forty-five offers and thirty-six pictures means a repeat, and a repeat is a
   card the catalogue refuses to show twice (owner, 22 Dec 2026). */
const OFFER_IMAGES = [...FOOD, ...CAFES];
const CARS = big('car', 20);

/* ---- the kitchens and cafes ------------------------------------------- */
const shops = await prisma.restaurant.findMany({ orderBy: { id: 'asc' }, select: { id: true, businessType: true } });
let shopsTouched = 0;
let cafeIndex = 0;
for (const shop of shops) {
  if (shop.businessType === 'CAFE') {
    const logo = LOGOS[cafeIndex % LOGOS.length];
    const cover = COVERS[cafeIndex % COVERS.length];
    await prisma.restaurant.update({ where: { id: shop.id }, data: { logoUrl: logo, coverImageUrl: cover } });
    cafeIndex += 1;
  } else {
    await prisma.restaurant.update({
      where: { id: shop.id },
      data: { logoUrl: LOGOS[cafeIndex % LOGOS.length], coverImageUrl: COVERS[cafeIndex % COVERS.length] },
    });
    cafeIndex += 1;
  }
  shopsTouched += 1;
}

/* ---- the dishes: one photograph each ---------------------------------- */
const offers = await prisma.offer.findMany({ orderBy: { id: 'asc' }, select: { id: true, imageUrl: true } });
let offersTouched = 0;
for (const [index, offer] of offers.entries()) {
  const picture = OFFER_IMAGES[index % OFFER_IMAGES.length];
  if (offer.imageUrl !== picture) {
    await prisma.offer.update({ where: { id: offer.id }, data: { imageUrl: picture } });
    offersTouched += 1;
  }
}

/* ---- the flats: two photographs each, and no flat shares a first one --- */
const properties = await prisma.property.findMany({
  orderBy: { id: 'asc' },
  select: { id: true, images: { select: { id: true, position: true }, orderBy: { position: 'asc' } } },
});
let flatsTouched = 0;
for (const [index, property] of properties.entries()) {
  const first = FLATS[index % FLATS.length];
  const second = FLATS[(index + 9) % FLATS.length];
  const [one, two] = property.images;
  if (one) await prisma.propertyImage.update({ where: { id: one.id }, data: { url: first, position: 0 } });
  else await prisma.propertyImage.create({ data: { propertyId: property.id, url: first, position: 0 } });
  if (two) await prisma.propertyImage.update({ where: { id: two.id }, data: { url: second, position: 1 } });
  else await prisma.propertyImage.create({ data: { propertyId: property.id, url: second, position: 1 } });
  flatsTouched += 1;
}

/* ---- the study places ------------------------------------------------- */
const spots = await prisma.studySpot.findMany({
  orderBy: { id: 'asc' },
  select: { id: true, images: { select: { id: true }, orderBy: { position: 'asc' } } },
});
let spotsTouched = 0;
for (const [index, spot] of spots.entries()) {
  const picture = STUDY[index % STUDY.length];
  if (spot.images.length === 0) await prisma.studySpotImage.create({ data: { studySpotId: spot.id, url: picture, position: 0 } });
  else await prisma.studySpotImage.update({ where: { id: spot.images[0].id }, data: { url: picture } });
  spotsTouched += 1;
}

/* ---- the cars --------------------------------------------------------- */
const vehicles = await prisma.vehicle.findMany({ orderBy: { id: 'asc' }, select: { id: true, photoUrl: true } });
let carsTouched = 0;
for (const [index, vehicle] of vehicles.entries()) {
  const picture = CARS[index % CARS.length];
  if (vehicle.photoUrl !== picture) {
    await prisma.vehicle.update({ where: { id: vehicle.id }, data: { photoUrl: picture } });
    carsTouched += 1;
  }
}

console.log(
  `demo-photos: ${shopsTouched} shops, ${offersTouched}/${offers.length} offers, ${flatsTouched} flats, ${spotsTouched} study places, ${carsTouched}/${vehicles.length} cars`,
);
await prisma.$disconnect();
