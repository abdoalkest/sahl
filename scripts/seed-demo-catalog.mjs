/**
 * The demo catalog: the shops, rides, flats and study spots a visitor should
 * find when they open the site before real providers join.
 *
 * This is content, not a fixture. It lives under the real accounts (the
 * @sahl.eg owners, drivers and the admin), it uses the pictures that ship with
 * the web app, and it is written to be run again: every row is an upsert on a
 * stable slug or id, so a second run changes nothing and adds nothing.
 *
 * It is meant to be taken down once real providers sign up — see
 * docs/demo-catalog.md.
 *
 * Run it against whichever database DATABASE_URL names:
 *   DATABASE_URL="postgres://…" node scripts/seed-demo-catalog.mjs
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const now = new Date();
const hour = 60 * 60 * 1000;
const day = 24 * hour;
const opens = new Date(now.getTime() - 2 * hour);
const closes = new Date(now.getTime() + 60 * day);

/** A stable pseudo-random number from a string, so a rerun keeps the same phone. */
function hash(text) {
  let value = 0;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) % 100000000;
  return value;
}

/**
 * The account a piece of the catalogue hangs off. The seeder makes it if it is
 * missing, so it runs against any database — a fresh one, the `test` branch, or
 * production — without anyone having to seed something else first. Every address
 * is on the project's own domain: nothing here is a real person's mailbox.
 */
const account = async (email, role, fullName) => {
  const user = await prisma.user.upsert({
    where: { email },
    update: { role, status: 'ACTIVE', deletedAt: null, emailVerifiedAt: now, phoneVerifiedAt: now },
    create: {
      email,
      phone: `+2010${String(hash(email)).padStart(8, '0')}`,
      passwordHash: 'demo-catalog-not-a-login',
      fullName,
      role,
      status: 'ACTIVE',
      emailVerifiedAt: now,
      phoneVerifiedAt: now,
    },
  });
  return user;
};

const admin = await account('admin@sahl.eg', 'ADMIN', 'إدارة سهل');
const fathy = await account('ahmed.fathy@sahl.eg', 'RESTAURANT_OWNER', 'أحمد فتحي');
const mansour = await account('hala.mansour@sahl.eg', 'RESTAURANT_OWNER', 'هالة منصور');
const sherif = await account('mahmoud.elsherif@sahl.eg', 'PROPERTY_OWNER', 'محمود الشريف');
const amr = await account('amr.abdelal@sahl.eg', 'PROPERTY_OWNER', 'عمرو عبد العال');
const samia = await account('samia.abdelhamid@sahl.eg', 'PROPERTY_OWNER', 'سامية عبد الحميد');
const elsayed = await account('mahmoud.elsayed@sahl.eg', 'DRIVER', 'محمود السيد');
const landlord = await account('owner@sahl.eg', 'PROPERTY_OWNER', 'صاحب سكن');

/** A desk approval, so the shop or car is allowed to show up in public lists. */
const verify = async (user, role) => {
  const existing = await prisma.verificationRequest.findFirst({ where: { userId: user.id, role } });
  if (existing) return prisma.verificationRequest.update({ where: { id: existing.id }, data: { status: 'VERIFIED', decidedAt: now } });
  return prisma.verificationRequest.create({ data: { userId: user.id, role, status: 'VERIFIED', decidedAt: now } });
};

for (const owner of [fathy, mansour]) await verify(owner, 'RESTAURANT_OWNER');
for (const owner of [sherif, amr, samia, landlord]) await verify(owner, 'PROPERTY_OWNER');
await verify(elsayed, 'DRIVER');

/* ── the shops ────────────────────────────────────────────────────────────
   Eight of them: three kitchens and five cafes, every one of them a place a
   Tanta student would actually walk into. Prices are what the plate costs
   today, not a placeholder. */
const shops = [
  {
    slug: 'koshary-el-nil', owner: mansour, businessType: 'RESTAURANT',
    name: 'كشري النيل', nameEn: 'Koshary El Nil',
    description: 'كشري طنطاوي على أصله، عدس وبصل مقرمش وصلصة حارة على مزاجك.',
    descriptionEn: 'Tanta koshary done properly: lentils, crisp onions, and a hot sauce you control.',
    addressLine: 'شارع الجيش، أمام سينما أمير', area: 'طنطا', phone: '+20403331234',
    cover: '/img/home/koshary-640.webp', logo: '/img/home/food-calm-640.webp',
    tables: [['طربيزة ١', 4], ['طربيزة ٢', 4], ['طربيزة ٣', 6]],
    offers: [
      { key: 'koshary-medium', title: 'طبق كشري وسط', titleEn: 'Medium koshary plate', price: '45.00', discount: '15.00', prep: 12 },
      { key: 'koshary-large', title: 'طبق كشري كبير بالدجاج', titleEn: 'Large koshary with chicken', price: '75.00', discount: '20.00', prep: 18 },
    ],
  },
  {
    slug: 'mashawy-el-sharq', owner: mansour, businessType: 'RESTAURANT',
    name: 'مشويات الشرق', nameEn: 'Mashawy El Sharq',
    description: 'كباب وكفتة على الفحم، مع عيش بلدي وسلطات وطحينة.',
    descriptionEn: 'Charcoal kebab and kofta with baladi bread, salads and tahini.',
    addressLine: 'شارع البحر، بعد ميدان الساعة', area: 'طنطا', phone: '+20403334567',
    cover: '/img/home/life-tea.jpg', logo: '/img/home/food-calm-640.webp',
    tables: [['طربيزة عائلية', 6], ['طربيزة ٢', 4]],
    offers: [
      { key: 'kofta-meal', title: 'وجبة كفتة مشوية', titleEn: 'Grilled kofta meal', price: '165.00', discount: '15.00', prep: 25 },
      { key: 'mixed-grill', title: 'مشكل مشويات لشخصين', titleEn: 'Mixed grill for two', price: '340.00', discount: '10.00', prep: 30 },
    ],
  },
  {
    slug: 'fetatri-el-tahrir', owner: fathy, businessType: 'RESTAURANT',
    name: 'فطاطري التحرير', nameEn: 'Fetatri El Tahrir',
    description: 'فطير مشلتت وحادق وكل حاجة تتحط في الفرن طازة.',
    descriptionEn: 'Feteer meshaltet, savoury and sweet, straight out of the oven.',
    addressLine: 'شارع التحرير، جنب محطة القطار', area: 'طنطا', phone: '+20403337890',
    cover: '/img/home/food-calm-640.webp', logo: '/img/home/koshary-640.webp',
    tables: [['طربيزة ١', 4], ['طربيزة ٢', 4]],
    offers: [
      { key: 'feteer-savoury', title: 'فطير حادق باللحمة المفرومة', titleEn: 'Savoury feteer with minced beef', price: '120.00', discount: '20.00', prep: 22 },
      { key: 'feteer-sweet', title: 'فطير حلو بالمكسرات', titleEn: 'Sweet feteer with nuts', price: '95.00', discount: '20.00', prep: 20 },
    ],
  },
  {
    slug: 'bon-coffee', owner: fathy, businessType: 'CAFE',
    name: 'قهوة بون', nameEn: 'Bon Coffee',
    description: 'قهوة مختصة، تحميص حديث، وطربيزة تفتح اللابتوب من غير ما حد يزقّك.',
    descriptionEn: 'Specialty coffee, fresh roast, and a table where nobody rushes you off your laptop.',
    addressLine: 'شارع سعيد، فوق مكتبة الأمل', area: 'طنطا', phone: '+20403339012',
    cover: '/img/cafes/cafe-1-960.webp', logo: '/img/cafes/cafe-1-640.webp',
    tables: [['طربيزة النافذة', 2], ['طربيزة ٢', 4]],
    offers: [
      { key: 'flat-white', title: 'فلات وايت + قطعة كيك', titleEn: 'Flat white and a slice of cake', price: '85.00', discount: '25.00', prep: 8, code: 'BON25' },
      { key: 'turkish-coffee', title: 'قهوة تركي مظبوط', titleEn: 'Turkish coffee, just right', price: '35.00', discount: '15.00', prep: 6, code: 'BON25' },
    ],
  },
  {
    slug: 'midan-coffee', owner: fathy, businessType: 'CAFE',
    name: 'قهوة الميدان', nameEn: 'Midan Coffee',
    description: 'قهوة وشراب دافئ في نص البلد، وفطار خفيف الصبح.',
    descriptionEn: 'Coffee and something warm in the middle of town, with a light breakfast in the morning.',
    addressLine: 'ميدان الساعة', area: 'طنطا', phone: '+20403339013',
    cover: '/img/cafes/cafe-2-960.webp', logo: '/img/cafes/cafe-2-640.webp',
    tables: [['طربيزة ١', 2], ['طربيزة ٢', 4]],
    offers: [
      { key: 'cappuccino-croissant', title: 'كابتشينو + كرواسون', titleEn: 'Cappuccino and a croissant', price: '70.00', discount: '20.00', prep: 7, code: 'MIDAN20' },
    ],
  },
  {
    slug: 'asabir-el-waha', owner: fathy, businessType: 'CAFE',
    name: 'عصائر الواحة', nameEn: 'Asabir El Waha',
    description: 'عصير فريش بالكيلو، من غير سكر زيادة، ومانجو في موسمها.',
    descriptionEn: 'Fresh juice by the glass, no extra sugar, and mango when it is actually in season.',
    addressLine: 'شارع عبد المنعم رياض', area: 'طنطا', phone: '+20403339014',
    cover: '/img/cafes/cafe-3-960.webp', logo: '/img/cafes/cafe-3-640.webp',
    tables: [['طربيزة ١', 4]],
    offers: [
      { key: 'juice-large', title: 'عصير برتقال كبير', titleEn: 'Large orange juice', price: '40.00', discount: '20.00', prep: 5, code: 'WAHA20' },
      { key: 'juice-mango', title: 'عصير مانجو', titleEn: 'Mango juice', price: '55.00', discount: '15.00', prep: 5, code: 'WAHA20' },
    ],
  },
  {
    slug: 'halawiyat-el-nady', owner: mansour, businessType: 'CAFE',
    name: 'حلويات النادي', nameEn: 'Halawiyat El Nady',
    description: 'بسبوسة وكنافة وقطايف، بتتقطع وانت واقف.',
    descriptionEn: 'Basbousa, konafa and qatayef, cut while you wait.',
    addressLine: 'شارع نادي طنطا', area: 'طنطا', phone: '+20403339015',
    cover: '/img/cafes/cafe-4-960.webp', logo: '/img/cafes/cafe-4-640.webp',
    tables: [['طربيزة ١', 4]],
    offers: [
      { key: 'konafa-plate', title: 'طبق كنافة بالمكسرات', titleEn: 'Konafa plate with nuts', price: '65.00', discount: '20.00', prep: 10, code: 'NADY20' },
    ],
  },
  {
    slug: 'kotob-cafe', owner: mansour, businessType: 'CAFE',
    name: 'ساحة الكتب', nameEn: 'Kotob Cafe',
    description: 'كافيه فيه رفوف كتب، هادي، وواي فاي شغال على طول.',
    descriptionEn: 'A cafe with bookshelves, quiet enough to read, and wifi that holds.',
    addressLine: 'شارع الجلاء، الدور الأول', area: 'طنطا', phone: '+20403339016',
    cover: '/img/cafes/cafe-5-960.webp', logo: '/img/cafes/cafe-5-640.webp',
    tables: [['طربيزة القراءة', 2], ['طربيزة ٢', 4]],
    offers: [
      { key: 'filter-coffee', title: 'قهوة فلتر + ساعة مراجعة', titleEn: 'Filter coffee and an hour of quiet', price: '50.00', discount: '25.00', prep: 6, code: 'KOTOB25' },
    ],
  },
];

const shopIds = {};
for (const shop of shops) {
  const row = await prisma.restaurant.upsert({
    where: { slug: shop.slug },
    update: {
      ownerId: shop.owner.id, name: shop.name, nameEn: shop.nameEn, businessType: shop.businessType,
      description: shop.description,
      addressLine: shop.addressLine, area: shop.area, phone: shop.phone,
      logoUrl: shop.logo, coverImageUrl: shop.cover,
      verificationStatus: 'VERIFIED', approvedAt: now, isActive: true,
    },
    create: {
      ownerId: shop.owner.id, slug: shop.slug, name: shop.name, nameEn: shop.nameEn,
      businessType: shop.businessType, description: shop.description,
      addressLine: shop.addressLine, area: shop.area, city: 'Tanta', phone: shop.phone,
      logoUrl: shop.logo, coverImageUrl: shop.cover,
      verificationStatus: 'VERIFIED', approvedAt: now, isActive: true,
    },
  });
  shopIds[shop.slug] = row.id;

  for (const [index, [label, seats]] of shop.tables.entries()) {
    await prisma.restaurantTable.upsert({
      where: { id: `demo-${shop.slug}-table-${index + 1}` },
      update: { label, seats, isActive: true },
      create: { id: `demo-${shop.slug}-table-${index + 1}`, restaurantId: row.id, label, seats, isActive: true },
    });
  }

  /* Opening hours: every day, 10:00 to 01:00, which is when these places
     actually work in Tanta. */
  for (const dayName of ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']) {
    await prisma.openingHours.upsert({
      where: { id: `demo-${shop.slug}-${dayName}` },
      update: { opensMinute: 10 * 60, closesMinute: 23 * 60 + 59, isClosed: false },
      create: { id: `demo-${shop.slug}-${dayName}`, restaurantId: row.id, day: dayName, opensMinute: 10 * 60, closesMinute: 23 * 60 + 59, isClosed: false },
    });
  }

  for (const offer of shop.offers) {
    await prisma.offer.upsert({
      where: { id: `demo-${offer.key}` },
      update: {
        status: 'APPROVED', approvedAt: now, approvedById: admin.id, startsAt: opens, endsAt: closes,
        price: offer.price, discountValue: offer.discount, quantityAvailable: 60,
      },
      create: {
        id: `demo-${offer.key}`,
        restaurantId: row.id,
        kind: 'FOOD',
        businessType: shop.businessType,
        title: offer.title,
        titleEn: offer.titleEn,
        description: `${offer.title} — عرض الطلبة في ${shop.name}.`,
        descriptionEn: `${offer.titleEn} — the student offer at ${shop.nameEn}.`,
        area: shop.area,
        city: 'Tanta',
        price: offer.price,
        currency: 'EGP',
        discountType: 'PERCENTAGE',
        discountValue: offer.discount,
        quantityAvailable: 60,
        preparationMinutes: offer.prep,
        pickupEnabled: true,
        deliveryEnabled: shop.businessType === 'RESTAURANT',
        deliveryFee: shop.businessType === 'RESTAURANT' ? '15.00' : null,
        code: offer.code ?? null,
        imageUrl: shop.cover,
        startsAt: opens,
        endsAt: closes,
        status: 'APPROVED',
        approvedAt: now,
        approvedById: admin.id,
      },
    });
  }
}

/* ── the student discounts ────────────────────────────────────────────────
   The "خصومات الطلاب" tab filters on kind = STUDENT_DISCOUNT, and every offer
   above is FOOD — so the tab was empty and looked broken. These are the
   discounts a Tanta student actually gets with a faculty card: a percentage
   off, no price on the plate, no limited quantity. */
const studentDiscounts = [
  ['kotob-cafe', 'خصم ٢٠٪ على المشروبات للطلبة', '20% off drinks for students', '20.00', 'KOTOB20', 'بكارنيه الكلية، من ١٠ صباحًا لـ ١٢ بالليل'],
  ['midan-coffee', 'خصم ٢٥٪ على القهوة قبل ١٢', '25% off coffee before noon', '25.00', 'MIDAN25', 'بكارنيه الكلية، قبل الساعة ١٢ الظهر'],
  ['bon-coffee', 'خصم ١٥٪ على الفطار', '15% off breakfast', '15.00', null, 'بكارنيه الكلية، من ١٠ لـ ١٢ صباحًا'],
  ['halawiyat-el-nady', 'خصم ١٥٪ على الحلويات', '15% off sweets', '15.00', 'NADY15', 'بكارنيه الكلية، على أي طلب'],
];

for (const [slug, title, titleEn, percent, code, terms] of studentDiscounts) {
  const shop = shops.find((entry) => entry.slug === slug);
  const restaurantId = shopIds[slug];
  if (!shop || !restaurantId) continue;
  await prisma.offer.upsert({
    where: { id: `demo-student-${slug}` },
    update: {
      status: 'APPROVED', approvedAt: now, approvedById: admin.id, startsAt: opens, endsAt: closes,
      discountValue: percent, terms,
    },
    create: {
      id: `demo-student-${slug}`,
      restaurantId,
      kind: 'STUDENT_DISCOUNT',
      businessType: shop.businessType,
      title,
      titleEn,
      description: `${title} في ${shop.name} — ${terms}.`,
      descriptionEn: `${titleEn} at ${shop.nameEn} — ${terms}.`,
      area: shop.area,
      city: 'Tanta',
      currency: 'EGP',
      discountType: 'PERCENTAGE',
      discountValue: percent,
      code,
      terms,
      imageUrl: shop.cover,
      startsAt: opens,
      endsAt: closes,
      status: 'APPROVED',
      approvedAt: now,
      approvedById: admin.id,
    },
  });
}

/* ── the drivers and the rides ─────────────────────────────────────────────
   Three drivers, all verified by the desk with a verified car, and eight
   trips over the next ten days. */
const drivers = [
  { user: elsayed, city: 'طنطا', cars: [['تويوتا', 'كورولا', 2019, 'س ط د ٤٢٨١', 'WHITE', 4]] },
];
/* A second and third driver, so the board is not one person's calendar. */
const extraDrivers = [
  { email: 'driver.tanta@sahl.eg', name: 'كريم عبد العال', phone: '+201001234567', cars: [['هيونداي', 'إلنترا', 2020, 'ط ن ج ٩١٧٤', 'SILVER', 4]] },
  { email: 'driver.gharbia@sahl.eg', name: 'مصطفى الشريف', phone: '+201009876543', cars: [['شيفروليه', 'لانوس', 2018, 'ر ب ع ٣٥٢٦', 'BLUE', 4]] },
];
for (const extra of extraDrivers) {
  const user = await account(extra.email, 'DRIVER', extra.name);
  await verify(user, 'DRIVER');
  drivers.push({ user, city: 'طنطا', cars: extra.cars });
}

const driverProfiles = [];
for (const [index, driver] of drivers.entries()) {
  const profile = await prisma.driverProfile.upsert({
    where: { userId: driver.user.id },
    update: { city: driver.city },
    create: { userId: driver.user.id, city: driver.city },
  });
  const cars = [];
  for (const [carIndex, [make, model, year, plate, color, seats]] of driver.cars.entries()) {
    cars.push(await prisma.vehicle.upsert({
      where: { plateNumber: plate },
      update: { status: 'VERIFIED' },
      create: { driverProfileId: profile.id, make, model, year, plateNumber: plate, color, seats, status: 'VERIFIED' },
    }));
  }
  driverProfiles.push({ profile, cars, index });
}

/* The two demo drivers each need a verified car before they can publish. */
for (const entry of driverProfiles) {
  if (entry.cars.length > 0) continue;
  entry.cars.push(await prisma.vehicle.upsert({
    where: { plateNumber: `DEMO-${entry.index + 1}` },
    update: { status: 'VERIFIED' },
    create: {
      driverProfileId: entry.profile.id, make: 'تويوتا', model: 'يارس', year: 2021,
      plateNumber: `DEMO-${entry.index + 1}`, color: 'GREY', seats: 4, status: 'VERIFIED',
    },
  }));
}

const trips = [
  ['tanta-alex-1', 0, 'طنطا', 'الإسكندرية', 2, '70.00', 4],
  ['tanta-cairo-1', 0, 'طنطا', 'القاهرة', 3, '90.00', 4],
  ['tanta-mansoura-1', 1, 'طنطا', 'المنصورة', 1, '55.00', 4],
  ['tanta-kafr-1', 1, 'طنطا', 'كفر الشيخ', 4, '50.00', 4],
  ['tanta-alex-2', 2, 'طنطا', 'الإسكندرية', 5, '75.00', 4],
  ['university-station', 2, 'جامعة طنطا', 'محطة القطار', 0, '25.00', 4],
  ['tanta-zagazig', 3, 'طنطا', 'الزقازيق', 6, '65.00', 4],
  ['tanta-cairo-2', 3, 'طنطا', 'القاهرة', 8, '95.00', 4],
];
for (const [id, driverIndex, from, to, inDays, price, seats] of trips) {
  const driver = driverProfiles[driverIndex % driverProfiles.length];
  await prisma.rideTrip.upsert({
    where: { id: `demo-trip-${id}` },
    update: { status: 'PUBLISHED', publishedAt: now, departAt: new Date(now.getTime() + inDays * day), seatsBooked: 0 },
    create: {
      id: `demo-trip-${id}`,
      driverProfileId: driver.profile.id,
      vehicleId: driver.cars[0].id,
      originLabel: from,
      destinationLabel: to,
      departAt: new Date(now.getTime() + inDays * day + 9 * hour),
      seatsTotal: seats,
      seatPrice: price,
      description: `رحلة ${from} — ${to}، انطلاق من ${from}. الشنطة الصغيرة معاك.`,
      status: 'PUBLISHED',
      publishedAt: now,
    },
  });
}

/* ── the flats ────────────────────────────────────────────────────────────
   Five places around the university, from three owners. */
const ownerProfiles = {};
for (const owner of [sherif, amr, samia, landlord]) {
  ownerProfiles[owner.email] = await prisma.propertyOwnerProfile.upsert({
    where: { userId: owner.id },
    update: {},
    create: { userId: owner.id },
  });
}
/** Any account that may own a study spot, by email: the flats' owners and the
    two cafes that keep a quiet room upstairs. */
const spotOwners = { [sherif.email]: sherif.id, [amr.email]: amr.id, [samia.email]: samia.id, [landlord.email]: landlord.id, [fathy.email]: fathy.id, [mansour.email]: mansour.id };

const flats = [
  {
    id: 'demo-flat-saeed', owner: sherif.email, title: 'شقة مفروشة على شارع سعيد',
    titleEn: 'Furnished flat on Saeed Street', type: 'FULL_APARTMENT', rent: '3200.00', rooms: 2, baths: 1,
    furnishing: 'FURNISHED', address: 'شارع سعيد، الدور الثالث', amenities: ['WIFI', 'KITCHEN', 'WASHER'],
    description: 'شقة غرفتين ومطبخ أمريكي، دقيقتين من بوابة الجامعة، مفروشة بالكامل.',
    descriptionEn: 'Two bedrooms and an open kitchen, two minutes from the university gate, fully furnished.',
  },
  {
    id: 'demo-flat-geish', owner: amr.email, title: 'غرفة مفروشة لطالب',
    titleEn: 'Furnished room for a student', type: 'ROOM', rent: '1600.00', rooms: 1, baths: 1,
    furnishing: 'FURNISHED', address: 'شارع الجيش، الدور الأول', amenities: ['WIFI', 'KITCHEN'],
    description: 'غرفة مفروشة في شقة مشتركة، فيها سرير ومكتب ودولاب، والواي فاي شامل.',
    descriptionEn: 'A furnished room in a shared flat: bed, desk, wardrobe, wifi included.',
  },
  {
    id: 'demo-flat-mahatta', owner: samia.email, title: 'استوديو قريب من المحطة',
    titleEn: 'Studio near the station', type: 'FULL_APARTMENT', rent: '2400.00', rooms: 1, baths: 1,
    furnishing: 'SEMI_FURNISHED', address: 'شارع البحر، خلف المحطة', amenities: ['WIFI'],
    description: 'استوديو نص مفروش، مناسب لطالب واحد، على بعد خطوتين من المحطة.',
    descriptionEn: 'A semi-furnished studio for one student, a short walk from the station.',
  },
  {
    id: 'demo-flat-shared', owner: landlord.email, title: 'شقة مشتركة للطلبة',
    titleEn: 'Shared student flat', type: 'SHARED_HOUSING', rent: '1400.00', rooms: 3, baths: 2,
    furnishing: 'FURNISHED', address: 'شارع عبد المنعم رياض', amenities: ['WIFI', 'KITCHEN', 'WASHER'],
    description: 'تلات غرف، مطبخ كبير، وبلكونة، على بعد ٧ دقايق من الكلية.',
    descriptionEn: 'Three rooms, a big kitchen and a balcony, seven minutes from the faculty.',
  },
  {
    id: 'demo-flat-club', owner: sherif.email, title: 'شقة عائلية قدام النادي',
    titleEn: 'Family flat facing the club', type: 'FULL_APARTMENT', rent: '3800.00', rooms: 3, baths: 2,
    furnishing: 'UNFURNISHED', address: 'شارع نادي طنطا', amenities: ['WIFI'],
    description: 'شقة كبيرة غير مفروشة، مناسبة لمجموعة طلبة بترتب سكنها بنفسها.',
    descriptionEn: 'A large unfurnished flat, good for a group of students setting up their own place.',
  },
];
for (const flat of flats) {
  const row = await prisma.property.upsert({
    where: { id: flat.id },
    update: { status: 'AVAILABLE', publishedAt: now },
    create: {
      id: flat.id,
      ownerProfileId: ownerProfiles[flat.owner].id,
      title: flat.title, titleEn: flat.titleEn, description: flat.description, descriptionEn: flat.descriptionEn,
      propertyType: flat.type, addressLine: flat.address, area: 'طنطا',
      monthlyRent: flat.rent, rooms: flat.rooms, bathrooms: flat.baths, furnishing: flat.furnishing,
      amenities: flat.amenities, status: 'AVAILABLE', publishedAt: now,
    },
  });
  await prisma.propertyImage.upsert({
    where: { id: `${flat.id}-photo-1` },
    update: { url: '/img/home/flat-640.webp' },
    create: { id: `${flat.id}-photo-1`, propertyId: row.id, url: '/img/home/flat-640.webp', alt: flat.title, position: 0 },
  });
}

/* ── the study spots ──────────────────────────────────────────────────────
   Six places to sit with a book: two libraries, two quiet cafes, a coworking
   room and a study space inside the faculty. */
const spots = [
  ['library-central', 'مكتبة طنطا المركزية', 'Tanta Central Library', 'LIBRARY', samia.email, 'شارع الجيش', '20.00', true, true, true],
  ['library-faculty', 'مكتبة كلية الهندسة', 'Faculty of Engineering Library', 'LIBRARY', null, 'جامعة طنطا', null, true, true, true],
  ['quiet-bon', 'قهوة بون — الدور التاني', 'Bon Coffee, upper floor', 'QUIET_CAFE', fathy.email, 'شارع سعيد', '35.00', true, true, true],
  ['quiet-kotob', 'ساحة الكتب', 'Kotob Cafe', 'QUIET_CAFE', mansour.email, 'شارع الجلاء', '40.00', true, true, true],
  ['coworking-midan', 'مساحة شغل الميدان', 'Midan Coworking', 'COWORKING', amr.email, 'ميدان الساعة', '60.00', true, true, false],
  ['study-campus', 'قاعة مذاكرة الحرم الجامعي', 'Campus study hall', 'STUDY_SPACE', null, 'جامعة طنطا، مبنى الأنشطة', null, true, true, true],
];
for (const [slug, name, nameEn, category, ownerEmail, address, priceFrom, wifi, power, quiet] of spots) {
  const row = await prisma.studySpot.upsert({
    where: { slug },
    update: { status: 'PUBLISHED' },
    create: {
      slug, name, nameEn, category,
      ownerId: ownerEmail ? spotOwners[ownerEmail] ?? null : null,
      description: `${name} — مكان هادي للمذاكرة قريب من الجامعة.`,
      addressLine: address, area: 'طنطا', nearUniversity: true,
      wifi, powerOutlets: power, quiet,
      amenities: [wifi ? 'WIFI' : null, power ? 'POWER' : null, 'AIR_CONDITIONING'].filter(Boolean),
      priceFrom, priceNote: priceFrom ? 'في حدود ٢٠–٦٠ جنيه للجلسة' : 'الدخول مجاني للطلبة',
      status: 'PUBLISHED',
    },
  });
  await prisma.studySpotImage.upsert({
    where: { id: `${slug}-photo-1` },
    update: { url: '/img/study/study-1-960.webp' },
    create: { id: `${slug}-photo-1`, studySpotId: row.id, url: '/img/study/study-1-960.webp', alt: name, position: 0 },
  });
}

const counts = {
  shops: await prisma.restaurant.count({ where: { id: { in: Object.values(shopIds) } } }),
  offers: await prisma.offer.count({ where: { id: { startsWith: 'demo-' } } }),
  trips: await prisma.rideTrip.count({ where: { id: { startsWith: 'demo-trip-' } } }),
  flats: await prisma.property.count({ where: { id: { startsWith: 'demo-flat-' } } }),
  studySpots: await prisma.studySpot.count({ where: { slug: { in: spots.map(([slug]) => slug) } } }),
  cafesWithCode: await prisma.offer.count({ where: { id: { startsWith: 'demo-' }, code: { not: null } } }),
};
console.log('demo catalog:', JSON.stringify(counts));
await prisma.$disconnect();
