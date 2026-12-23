/**
 * The rows a test run needs to exist before any test starts.
 *
 * A fresh database has nothing in it, and several tests look for a shop, an
 * offer, a ride or a flat to work with. They used to find those rows on a
 * developer's machine and nowhere else, so CI was red on every push.
 *
 * Everything here is an upsert on a stable key, so running it twice changes
 * nothing. It is demo content for a test environment, not real data: the
 * addresses are @sahl.eg and the passwords are placeholders that cannot log in.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const adminEmail = process.env.ADMIN_EMAIL ?? 'admin@example.invalid';
const now = new Date();
const hour = 60 * 60 * 1000;

const user = (email, role, fullName) => prisma.user.upsert({
  where: { email },
  update: { role, status: 'ACTIVE', deletedAt: null, emailVerifiedAt: now, phoneVerifiedAt: now },
  create: {
    email,
    phone: `+2010${String(Math.abs(hash(email)) % 100000000).padStart(8, '0')}`,
    passwordHash: 'ci-placeholder-not-a-login',
    fullName,
    role,
    status: 'ACTIVE',
    emailVerifiedAt: now,
    phoneVerifiedAt: now,
  },
});

/** A stable pseudo-random number from a string, so a rerun keeps the same phone. */
function hash(text) {
  let value = 0;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) % 100000000;
  return value;
}

const admin = await user(adminEmail, 'ADMIN', 'CI Admin');
const cafeOwner = await user('ahmed.fathy@sahl.eg', 'RESTAURANT_OWNER', 'أحمد فتحي');
const kitchenOwner = await user('hala.mansour@sahl.eg', 'RESTAURANT_OWNER', 'هالة منصور');
const driver = await user('mahmoud.elsayed@sahl.eg', 'DRIVER', 'محمود السيد');
const landlord = await user('owner@sahl.eg', 'PROPERTY_OWNER', 'صاحب سكن');

const shop = (ownerId, slug, name, businessType) => prisma.restaurant.upsert({
  where: { slug },
  update: { ownerId, businessType, verificationStatus: 'VERIFIED', approvedAt: now, isActive: true },
  create: {
    ownerId,
    slug,
    name,
    businessType,
    addressLine: 'شارع الجيش',
    area: 'طنطا',
    phone: `+2010${String(Math.abs(hash(slug)) % 100000000).padStart(8, '0')}`,
    verificationStatus: 'VERIFIED',
    approvedAt: now,
    isActive: true,
  },
});

const cafe = await shop(cafeOwner.id, 'قهوة-بون', 'قهوة بون', 'CAFE');
const koshary = await shop(kitchenOwner.id, 'kishari-el-nil', 'كشري النيل', 'RESTAURANT');

/** An offer that is live right now, on the shop it belongs to. */
const offer = (restaurantId, title, price, kind, businessType, extra = {}) => prisma.offer.upsert({
  where: { id: `seed${businessType === 'CAFE' ? 'cafe' : 'food'}offer01` },
  update: {
    status: 'APPROVED',
    approvedAt: now,
    approvedById: admin.id,
    startsAt: new Date(now.getTime() - hour),
    endsAt: new Date(now.getTime() + 30 * 24 * hour),
    price,
    quantityAvailable: 50,
    /* A photo, so the offer page never prints «مفيش صور لسه» to a visitor. */
    imageUrl: businessType === 'CAFE' ? '/img/cafes/cafe-1-640.webp' : '/img/home/food-calm-640.webp',
  },
  create: {
    id: `seed${businessType === 'CAFE' ? 'cafe' : 'food'}offer01`,
    restaurantId,
    title,
    description: `${title} — عرض تجريبي لبيئة الاختبار.`,
    kind,
    businessType,
    area: 'طنطا',
    price,
    imageUrl: businessType === 'CAFE' ? '/img/cafes/cafe-1-640.webp' : '/img/home/food-calm-640.webp',
    /* A real discount, so the catalog has a "was" price to show. */
    discountType: 'PERCENTAGE',
    discountValue: '25.00',
    quantityAvailable: 50,
    preparationMinutes: 20,
    pickupEnabled: true,
    deliveryEnabled: true,
    deliveryFee: '15.00',
    status: 'APPROVED',
    approvedAt: now,
    approvedById: admin.id,
    startsAt: new Date(now.getTime() - hour),
    endsAt: new Date(now.getTime() + 30 * 24 * hour),
    ...extra,
  },
});

await offer(cafe.id, 'قهوة مختصة + حاجة حلوة', '75.00', 'FOOD', 'CAFE');
await offer(koshary.id, 'طبق كشري وسط', '45.00', 'FOOD', 'RESTAURANT');

/* A driver who may publish: verified by the desk, with a confirmed mobile, an
   approved car, and a ride on the board for the next few days. */
await prisma.verificationRequest.upsert({
  where: { id: 'seeddriver0001' },
  update: { status: 'VERIFIED', decidedAt: now },
  create: { id: 'seeddriver0001', userId: driver.id, role: 'DRIVER', status: 'VERIFIED', decidedAt: now },
});
const driverProfile = await prisma.driverProfile.upsert({
  where: { userId: driver.id },
  update: {},
  create: { userId: driver.id, city: 'طنطا' },
});
const car = await prisma.vehicle.upsert({
  where: { plateNumber: 'SEED-1234' },
  update: { status: 'VERIFIED' },
  create: { driverProfileId: driverProfile.id, make: 'تويوتا', model: 'كورولا', year: 2019, plateNumber: 'SEED-1234', color: 'WHITE', seats: 4, status: 'VERIFIED' },
});
await prisma.rideTrip.upsert({
  where: { id: 'seedtrip0001' },
  update: { status: 'PUBLISHED', publishedAt: now, departAt: new Date(now.getTime() + 48 * hour), seatsBooked: 0 },
  create: {
    id: 'seedtrip0001',
    driverProfileId: driverProfile.id,
    vehicleId: car.id,
    originLabel: 'طنطا',
    destinationLabel: 'الإسكندرية',
    departAt: new Date(now.getTime() + 48 * hour),
    seatsTotal: 4,
    seatPrice: '60.00',
    description: 'رحلة تجريبية لبيئة الاختبار.',
    status: 'PUBLISHED',
    publishedAt: now,
  },
});

/* A flat on the board, from an owner the desk has approved. */
await prisma.verificationRequest.upsert({
  where: { id: 'seedowner0001' },
  update: { status: 'VERIFIED', decidedAt: now },
  create: { id: 'seedowner0001', userId: landlord.id, role: 'PROPERTY_OWNER', status: 'VERIFIED', decidedAt: now },
});
const landlordProfile = await prisma.propertyOwnerProfile.upsert({
  where: { userId: landlord.id },
  update: {},
  create: { userId: landlord.id },
});
await prisma.property.upsert({
  where: { id: 'seedflat0001' },
  update: { status: 'AVAILABLE', publishedAt: now },
  create: {
    id: 'seedflat0001',
    ownerProfileId: landlordProfile.id,
    title: 'شقة قريبة من الجامعة',
    description: 'شقة تجريبية لبيئة الاختبار، غرفتين ومطبخ.',
    propertyType: 'FULL_APARTMENT',
    addressLine: 'شارع سعيد',
    area: 'طنطا',
    monthlyRent: '2500.00',
    rooms: 2,
    bathrooms: 1,
    furnishing: 'FURNISHED',
    amenities: ['WIFI'],
    status: 'AVAILABLE',
    publishedAt: now,
  },
});
/* A flat with no photo is the first thing a visitor sees in housing, and it
   says "no photos yet". The seed carries the pictures the fixture world uses. */
const flatPhotos = [
  { id: 'seedflat0001img0', url: '/img/home/flat-640.webp', position: 0 },
  { id: 'seedflat0001img1', url: '/img/home/arch-calm-640.webp', position: 1 },
];
for (const photo of flatPhotos) {
  await prisma.propertyImage.upsert({
    where: { id: photo.id },
    update: { url: photo.url, position: photo.position },
    create: { ...photo, propertyId: 'seedflat0001', alt: 'شقة قريبة من الجامعة' },
  });
}

console.log('seeded: admin, two shops with live offers, a driver with a published ride, and a flat');
await prisma.$disconnect();
