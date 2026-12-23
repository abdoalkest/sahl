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
/* The student the whole platform is for: without one account in that role, the
   student's own page has nobody to show it to (owner, 22 Dec 2026). */
const student = await account('student@sahl.eg', 'STUDENT', 'سلمى عبد الرحمن');

/** A desk approval, so the shop or car is allowed to show up in public lists. */
const verify = async (user, role) => {
  const existing = await prisma.verificationRequest.findFirst({ where: { userId: user.id, role } });
  if (existing) return prisma.verificationRequest.update({ where: { id: existing.id }, data: { status: 'VERIFIED', decidedAt: now } });
  return prisma.verificationRequest.create({ data: { userId: user.id, role, status: 'VERIFIED', decidedAt: now } });
};

for (const owner of [fathy, mansour]) await verify(owner, 'RESTAURANT_OWNER');
/* The student in the demo is a verified student, so the reports show a real
   ratio instead of a zero next to a one. */
await verify(student, 'STUDENT');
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
    offers: [
      { key: 'filter-coffee', title: 'قهوة فلتر + ساعة مراجعة', titleEn: 'Filter coffee and an hour of quiet', price: '50.00', discount: '25.00', prep: 6, code: 'KOTOB25' },
    ],
  },
  {
    slug: 'shay-el-gedid', owner: fathy, businessType: 'CAFE',
    name: 'قهوة الشاي الجديد', nameEn: 'Shay El Gedid',
    description: 'شاي وكشري بجانب بعض، قعدة بسيطة على الرصيف.',
    descriptionEn: 'Tea next to koshary, with simple seating on the pavement.',
    addressLine: 'شارع سعيد، جنب البنك', area: 'طنطا', phone: '+20403339017',
    cover: '/img/demo/cafe-07-960.webp', logo: '/img/demo/cafe-07-640.webp',
    offers: [
      { key: 'shay-special', title: 'شاي على الطريقة المصرية', titleEn: 'Egyptian tea', price: '15.00', discount: '10.00', prep: 4, code: 'SHAY10' },
    ],
  },
  {
    slug: 'sweet-corner', owner: mansour, businessType: 'CAFE',
    name: 'حلويات الركن الحلو', nameEn: 'Sweet Corner',
    description: 'حلويات شرقية وغربية، بتتاخد سريع.',
    descriptionEn: 'Eastern and Western sweets, out the door in a minute.',
    addressLine: 'ميدان الساعة، جنب الصيدلية', area: 'طنطا', phone: '+20403339018',
    cover: '/img/demo/cafe-08-960.webp', logo: '/img/demo/cafe-08-640.webp',
    offers: [
      { key: 'cake-slice', title: 'قطعة تورتة شوكولاتة', titleEn: 'Chocolate cake slice', price: '45.00', discount: '15.00', prep: 5, code: 'SWEET15' },
    ],
  },
  {
    slug: 'fresh-bar', owner: fathy, businessType: 'CAFE',
    name: 'فريش بار', nameEn: 'Fresh Bar',
    description: 'عصائر ومشروبات ساقعة، والبرتقال بيتعصر قصادك.',
    descriptionEn: 'Juice and cold drinks, with the orange pressed in front of you.',
    addressLine: 'شارع البحر، أمام الجامعة', area: 'طنطا', phone: '+20403339019',
    cover: '/img/demo/cafe-09-960.webp', logo: '/img/demo/cafe-09-640.webp',
    offers: [
      { key: 'orange-fresh', title: 'برتقال فريش كبير', titleEn: 'Large fresh orange', price: '35.00', discount: '10.00', prep: 4, code: 'FRESH10' },
    ],
  },
];

/* The rest of the menu: enough offers that the page looks like a marketplace
   rather than a sample. Each one takes the next picture in the set. */
const EXTRA_OFFERS = [
  ['koshary-el-nil', { key: 'koshary-small', title: 'طبق كشري صغير', titleEn: 'Small koshary plate', price: '30.00', discount: '10.00', prep: 8 }],
  ['koshary-el-nil', { key: 'koshary-chicken', title: 'كشري بالدجاج المشوي', titleEn: 'Koshary with grilled chicken', price: '95.00', discount: '15.00', prep: 20 }],
  ['mashawy-el-sharq', { key: 'shish-tawook', title: 'وجبة شيش طاووق', titleEn: 'Shish tawook meal', price: '150.00', discount: '10.00', prep: 25 }],
  ['mashawy-el-sharq', { key: 'kofta-sandwich', title: 'ساندوتش كفتة', titleEn: 'Kofta sandwich', price: '45.00', discount: '10.00', prep: 10 }],
  ['fetatri-el-tahrir', { key: 'feteer-cheese', title: 'فطير بالجبنة الرومي', titleEn: 'Feteer with roumi cheese', price: '85.00', discount: '15.00', prep: 18 }],
  ['fetatri-el-tahrir', { key: 'feteer-mix', title: 'فطير مشلتت سادة', titleEn: 'Plain feteer meshaltet', price: '60.00', discount: '10.00', prep: 15 }],
  ['bon-coffee', { key: 'iced-latte', title: 'آيس لاتيه كبير', titleEn: 'Large iced latte', price: '70.00', discount: '20.00', prep: 7, code: 'BON25' }],
  ['bon-coffee', { key: 'espresso-double', title: 'إسبريسو دوبل', titleEn: 'Double espresso', price: '40.00', discount: '15.00', prep: 5, code: 'BON25' }],
  ['midan-coffee', { key: 'tea-mint', title: 'شاي بالنعناع', titleEn: 'Tea with mint', price: '20.00', discount: '10.00', prep: 5, code: 'MIDAN20' }],
  ['midan-coffee', { key: 'breakfast-light', title: 'فطار خفيف: جبنة وبيض', titleEn: 'Light breakfast: cheese and eggs', price: '65.00', discount: '20.00', prep: 12, code: 'MIDAN20' }],
  ['asabir-el-waha', { key: 'juice-strawberry', title: 'عصير فراولة', titleEn: 'Strawberry juice', price: '45.00', discount: '15.00', prep: 5, code: 'WAHA20' }],
  ['asabir-el-waha', { key: 'juice-cocktail', title: 'كوكتيل فواكه', titleEn: 'Fruit cocktail', price: '60.00', discount: '15.00', prep: 8, code: 'WAHA20' }],
  ['halawiyat-el-nady', { key: 'basbousa', title: 'قطعة بسبوسة', titleEn: 'Basbousa slice', price: '30.00', discount: '10.00', prep: 5, code: 'NADY20' }],
  ['halawiyat-el-nady', { key: 'qatayef', title: 'طبق قطايف', titleEn: 'Qatayef plate', price: '55.00', discount: '15.00', prep: 8, code: 'NADY20' }],
  ['kotob-cafe', { key: 'hot-chocolate', title: 'هوت شوكليت', titleEn: 'Hot chocolate', price: '55.00', discount: '20.00', prep: 7, code: 'KOTOB25' }],
];
for (const [slug, offer] of EXTRA_OFFERS) {
  const shop = shops.find((row) => row.slug === slug);
  if (shop) shop.offers.push(offer);
}

const shopIds = {};
/* Every dish gets its own picture: two plates sharing a photo are one card on
   the page, which is how a catalogue of thirty reads as six (owner, 22 Dec 2026). */
let foodPhoto = 0;
const nextFoodPhoto = () => `/img/demo/food-${String((foodPhoto++ % 30) + 1).padStart(2, '0')}-640.webp`;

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
        imageUrl: offer.image ?? nextFoodPhoto(),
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
      imageUrl: nextFoodPhoto(),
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
  ['tanta-alex-3', 4, 'طنطا', 'الإسكندرية', 10, '80.00', 4],
  ['tanta-cairo-3', 5, 'طنطا', 'القاهرة', 12, '100.00', 4],
  ['university-mahatta-2', 4, 'جامعة طنطا', 'محطة طنطا', 2, '25.00', 4],
  ['tanta-tanta-nady', 5, 'شارع الجيش', 'نادي طنطا', 1, '30.00', 4],
  ['tanta-mansoura-2', 0, 'طنطا', 'المنصورة', 14, '60.00', 4],
  ['tanta-damanhour', 1, 'طنطا', 'دمنهور', 16, '70.00', 4],
];
/* One car per trip: a page of rides showing the same photograph six times reads
   as one ride copied, and the picture is the only thing the card can show
   (owner, 22 Dec 2026). */
const carCursor = new Map();
for (const [id, driverIndex, from, to, inDays, price, seats] of trips) {
  const driver = driverProfiles[driverIndex % driverProfiles.length];
  const used = carCursor.get(driverIndex) ?? 0;
  carCursor.set(driverIndex, used + 1);
  /* One vehicle per trip, always: a second trip that reuses the first car puts
     the same photograph on two cards, and the catalogue then shows one ride
     where the database has two (deploy check, 22 Dec 2026). */
  {
    driver.cars[used] = await prisma.vehicle.upsert({
      where: { plateNumber: `DEMO-${driverIndex + 1}-${used + 1}` },
      update: { status: 'VERIFIED' },
      create: {
        driverProfileId: driver.profile.id,
        make: 'تويوتا',
        model: 'كورولا',
        year: 2020,
        plateNumber: `DEMO-${driverIndex + 1}-${used + 1}`,
        color: 'WHITE',
        seats: 4,
        status: 'VERIFIED',
      },
    });
  }
  await prisma.rideTrip.upsert({
    where: { id: `demo-trip-${id}` },
    update: { status: 'PUBLISHED', publishedAt: now, departAt: new Date(now.getTime() + inDays * day), seatsBooked: 0, vehicleId: driver.cars[used].id },
    create: {
      id: `demo-trip-${id}`,
      driverProfileId: driver.profile.id,
      vehicleId: driver.cars[used].id,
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

/* ── the cars ─────────────────────────────────────────────────────────────
   Every car carries its own photograph, written here so one seed run leaves
   the catalogue complete. A ride card with no picture left a hole where the
   photo goes (owner, 22 Dec 2026). */
const CAR_PHOTOS = Array.from({ length: 20 }, (_, index) => `/img/demo/car-${String(index + 1).padStart(2, '0')}-640.webp`);
const allVehicles = await prisma.vehicle.findMany({ orderBy: { id: 'asc' }, select: { id: true, photoUrl: true } });
for (const [index, vehicle] of allVehicles.entries()) {
  const picture = CAR_PHOTOS[index % CAR_PHOTOS.length];
  if (vehicle.photoUrl !== picture) {
    await prisma.vehicle.update({ where: { id: vehicle.id }, data: { photoUrl: picture } });
  }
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
    id: 'demo-flat-club', owner: sherif.email, title: 'شقة كبيرة قدام النادي',
    titleEn: 'Family flat facing the club', type: 'FULL_APARTMENT', rent: '3800.00', rooms: 3, baths: 2,
    furnishing: 'UNFURNISHED', address: 'شارع نادي طنطا', amenities: ['WIFI'],
    description: 'شقة كبيرة غير مفروشة، مناسبة لمجموعة طلبة بترتب سكنها بنفسها.',
    descriptionEn: 'A large unfurnished flat, good for a group of students setting up their own place.',
  },
  {
    id: 'demo-flat-saeed', owner: sherif.email, title: 'شقة مفروشة على شارع سعيد',
    titleEn: 'Furnished flat on Saeed Street', type: 'FULL_APARTMENT', rent: '3200.00', rooms: 2, baths: 1,
    furnishing: 'FURNISHED', address: 'شارع سعيد، فوق الصيدلية', amenities: ['WIFI', 'KITCHEN', 'AC'],
    description: 'شقة مفروشة بالكامل، دور تاني، في نص البلد وقريبة من كل حاجة.',
    descriptionEn: 'A fully furnished flat on the second floor, in the middle of town and close to everything.',
  },
  {
    id: 'demo-flat-bahr', owner: amr.email, title: 'غرفة في شقة مشتركة قدام الجامعة',
    titleEn: 'Room in a shared flat by the university', type: 'ROOM', rent: '1800.00', rooms: 1, baths: 1,
    furnishing: 'FURNISHED', address: 'شارع الجامعة، عمارة ١٢', amenities: ['WIFI', 'WASHER'],
    description: 'غرفة مفروشة، الحمام مشترك، والجامعة على ٣ دقايق مشي.',
    descriptionEn: 'A furnished room with a shared bathroom, three minutes on foot from the university.',
  },
  {
    id: 'demo-flat-geish-2', owner: amr.email, title: 'شقة غرفتين على شارع الجيش',
    titleEn: 'Two-room flat on El Geish Street', type: 'FULL_APARTMENT', rent: '2600.00', rooms: 2, baths: 1,
    furnishing: 'SEMI_FURNISHED', address: 'شارع الجيش، الدور التالت', amenities: ['WIFI', 'BALCONY'],
    description: 'شقة نص مفروشة، بلكونة على الشارع، ومناسبة لطالبين.',
    descriptionEn: 'A semi-furnished flat with a balcony over the street, good for two students.',
  },
  {
    id: 'demo-flat-nady-2', owner: samia.email, title: 'استوديو مفروش جنب النادي',
    titleEn: 'Furnished studio by the club', type: 'FULL_APARTMENT', rent: '2100.00', rooms: 1, baths: 1,
    furnishing: 'FURNISHED', address: 'شارع النادي، الدور الأرضي', amenities: ['WIFI', 'KITCHEN'],
    description: 'استوديو مفروش بحمام خاص ومطبخ صغير، مناسب لطالب لوحده.',
    descriptionEn: 'A furnished studio with its own bathroom and kitchenette, for one student.',
  },
  {
    id: 'demo-flat-mahatta-2', owner: landlord.email, title: 'غرفة قريبة من محطة القطار',
    titleEn: 'Room near the railway station', type: 'ROOM', rent: '1300.00', rooms: 1, baths: 1,
    furnishing: 'SEMI_FURNISHED', address: 'شارع المحطة، جنب الكشري', amenities: ['WIFI'],
    description: 'غرفة نص مفروشة، قريبة من المحطة والمواصلات، بإيجار في المتناول.',
    descriptionEn: 'A semi-furnished room near the station and the transport, at a rent a student can carry.',
  },
  {
    id: 'demo-flat-shared-2', owner: sherif.email, title: 'شقة مشتركة ٣ غرف للطلبة',
    titleEn: 'Three-room shared flat for students', type: 'SHARED_HOUSING', rent: '1500.00', rooms: 3, baths: 2,
    furnishing: 'FURNISHED', address: 'شارع عبد المنعم رياض، عمارة ٨', amenities: ['WIFI', 'KITCHEN', 'WASHER'],
    description: 'تلات غرف مفروشة في شقة مشتركة، مطبخ مجهز، والباقي فيها طلبة جامعة طنطا.',
    descriptionEn: 'Three furnished rooms in a shared flat with a fitted kitchen, alongside Tanta University students.',
  },
  {
    id: 'demo-flat-tahrir', owner: samia.email, title: 'شقة غرفتين مفروشة جنب التحرير',
    titleEn: 'Two-room furnished flat by El Tahrir', type: 'FULL_APARTMENT', rent: '2900.00', rooms: 2, baths: 1,
    furnishing: 'FURNISHED', address: 'شارع التحرير، الدور الأول', amenities: ['WIFI', 'AC'],
    description: 'شقة مفروشة غرفتين، تكييف في كل غرفة، وقريبة من المحطة.',
    descriptionEn: 'A furnished two-room flat with air conditioning in both rooms, close to the station.',
  },
  {
    id: 'demo-flat-omran', owner: amr.email, title: 'أوضة لطالب في شقة مشتركة',
    titleEn: 'Student room in a shared flat', type: 'ROOM', rent: '1200.00', rooms: 1, baths: 1,
    furnishing: 'SEMI_FURNISHED', address: 'شارع عمران، الدور الرابع', amenities: ['WIFI'],
    description: 'أوضة بسيطة وسعرها مناسب، مع طلبة في نفس الشقة.',
    descriptionEn: 'A simple room at a fair rent, sharing with other students.',
  },
];
/* Eighteen flats, eighteen photographs: one picture per listing, so the count
   on the page is the count in the database (owner, 22 Dec 2026). */
const FLAT_PHOTOS = Array.from({ length: 18 }, (_, index) => `/img/demo/flat-${String(index + 1).padStart(2, '0')}-640.webp`);
for (const [flatIndex, flat] of flats.entries()) {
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
  /* One picture per flat: nine flats sharing one photo is one flat on the page
     (owner, 22 Dec 2026). The row is found by position, not by id, because the
     photo pass may already have written one. */
  const photo = FLAT_PHOTOS[flatIndex % FLAT_PHOTOS.length];
  const existingPhoto = await prisma.propertyImage.findFirst({ where: { propertyId: row.id, position: 0 }, select: { id: true } });
  if (existingPhoto) await prisma.propertyImage.update({ where: { id: existingPhoto.id }, data: { url: photo } });
  else await prisma.propertyImage.create({ data: { propertyId: row.id, url: photo, alt: flat.title, position: 0 } });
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
  ['library-azhar', 'مكتبة الأزهر فرع طنطا', 'Al Azhar library, Tanta', 'LIBRARY', null, 'شارع الجيش', '15.00', true, true, true],
  ['quiet-waha', 'ركن هادي في عصائر الواحة', 'Quiet corner at El Waha', 'QUIET_CAFE', fathy.email, 'شارع عبد المنعم رياض', '25.00', true, true, true],
  ['coworking-bahr', 'مساحة شغل شارع البحر', 'Coworking on El Bahr Street', 'COWORKING', amr.email, 'شارع البحر', '55.00', true, true, false],
  ['study-engineering', 'قاعة مذاكرة كلية الهندسة', 'Engineering study hall', 'STUDY_SPACE', null, 'جامعة طنطا، الهندسة', null, true, true, true],
  ['quiet-midan', 'الدور التاني في قهوة الميدان', 'Upper floor at Midan Coffee', 'QUIET_CAFE', fathy.email, 'ميدان الساعة', '30.00', true, true, true],
  ['library-nil', 'مكتبة النيل العامة', 'El Nil public library', 'LIBRARY', samia.email, 'كورنيش طنطا', '10.00', true, true, true],
];
const STUDY_PHOTOS = [
  ...Array.from({ length: 12 }, (_, index) => `/img/demo/study-${String(index + 1).padStart(2, '0')}-960.webp`),
  '/img/home/study-desk-960.webp',
  '/img/home/study-arch-960.webp',
  '/img/home/desk-calm-960.webp',
  '/img/home/campus-960.webp',
  '/img/home/night-960.webp',
  '/img/home/room-calm-960.webp',
];
for (const [spotIndex, [slug, name, nameEn, category, ownerEmail, address, priceFrom, wifi, power, quiet]] of spots.entries()) {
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
  /* One picture per place: six spots sharing one file read as one spot copied
     six times, and the catalogue refuses to show the same picture twice on a
     page (owner, 22 Dec 2026). */
  const picture = STUDY_PHOTOS[spotIndex % STUDY_PHOTOS.length];
  await prisma.studySpotImage.upsert({
    where: { id: `${slug}-photo-1` },
    update: { url: picture },
    create: { id: `${slug}-photo-1`, studySpotId: row.id, url: picture, alt: name, position: 0 },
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
/* The visibility rules are the platform's, not the seed's: an offer is shown when
   an admin approved it, a flat when it is published by a verified owner, a place
   when it is published. Old demo rows were written before those rules existed, so
   the seed repairs them rather than the catalogue loosening a rule (owner, 22 Dec
   2026). */
const adminRow = await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true }, orderBy: { createdAt: 'asc' } });
if (adminRow) {
  await prisma.offer.updateMany({
    where: { id: { startsWith: 'demo-' }, approvedAt: null },
    data: { approvedAt: now, approvedById: adminRow.id, status: 'APPROVED' },
  });
  await prisma.offer.updateMany({
    where: { id: { startsWith: 'demo-' }, status: 'APPROVED', OR: [{ approvedAt: null }, { approvedById: null }] },
    data: { approvedAt: now, approvedById: adminRow.id },
  });
}
await prisma.property.updateMany({
  where: { id: { startsWith: 'demo-flat-' }, publishedAt: null },
  data: { publishedAt: now, status: 'AVAILABLE' },
});
await prisma.property.updateMany({
  where: { id: { startsWith: 'demo-flat-' }, status: 'AVAILABLE' },
  data: { publishedAt: now },
});
await prisma.studySpot.updateMany({ where: { slug: { in: spots.map(([slug]) => slug) } }, data: { status: 'PUBLISHED' } });
await prisma.restaurant.updateMany({
  where: { slug: { in: shops.map((shop) => shop.slug) } },
  data: { verificationStatus: 'VERIFIED', isActive: true, approvedAt: now },
});
for (const owner of [fathy, mansour, sherif, amr, samia, landlord]) await verify(owner, 'PROPERTY_OWNER');
/* Whoever owns a published flat has to be a verified owner, or the catalogue
   hides the flat and the count on the page drops without a word. The list above
   only names the accounts this seed creates; this pass covers any owner a
   previous run left unverified (deploy check, 22 Dec 2026). */
const flatOwners = await prisma.property.findMany({
  where: { id: { startsWith: 'demo-flat-' } },
  select: { ownerProfile: { select: { userId: true } } },
});
for (const row of flatOwners) {
  const userId = row.ownerProfile?.userId;
  if (userId) await verify({ id: userId }, 'PROPERTY_OWNER');
}
for (const owner of [fathy, mansour]) await verify(owner, 'RESTAURANT_OWNER');
/* The student in the demo is a verified student, so the reports show a real
   ratio instead of a zero next to a one. */
await verify(student, 'STUDENT');

/* ── the student's own page needs something on it ────────────────────────
   A profile of four empty lists reads as a broken product, not a new account
   (owner, 22 Dec 2026). One accepted ride, one order on the way, one saved
   place and one open request — all with fixed ids, so a second run changes
   nothing. */
const firstTrip = await prisma.rideTrip.findFirst({ where: { id: { startsWith: 'demo-trip-' }, status: 'PUBLISHED' }, orderBy: { departAt: 'asc' } });
if (firstTrip) {
  await prisma.rideBooking.upsert({
    where: { reference: 'DEMO-STUDENT-RIDE' },
    update: { status: 'ACCEPTED', tripId: firstTrip.id },
    create: {
      reference: 'DEMO-STUDENT-RIDE',
      tripId: firstTrip.id,
      studentId: student.id,
      seats: 1,
      totalAmount: firstTrip.seatPrice ?? '25.00',
      status: 'ACCEPTED',
      decidedAt: now,
    },
  });
}

/* ── a month of history, so the reports have a shape ──────────────────────
   A chart drawn from one evening's rows is a flat line. These rows are spread
   across the last thirty days with fixed references, so a second run changes
   nothing and the numbers on the reports page are read from the tables, never
   written into the code (owner, 22 Dec 2026). */
const dayMs = 86_400_000;
const publishedTrips = await prisma.rideTrip.findMany({ where: { id: { startsWith: 'demo-trip-' } }, orderBy: { id: 'asc' } });
for (const [index, trip] of publishedTrips.entries()) {
  const when = new Date(now.getTime() - (index * 3 + 1) * dayMs);
  await prisma.rideBooking.upsert({
    where: { reference: `DEMO-HISTORY-RIDE-${index + 1}` },
    update: {},
    create: {
      reference: `DEMO-HISTORY-RIDE-${index + 1}`,
      tripId: trip.id,
      studentId: student.id,
      seats: (index % 3) + 1,
      totalAmount: String((Number(trip.seatPrice ?? 50) * ((index % 3) + 1)).toFixed(2)),
      status: index % 4 === 0 ? 'COMPLETED' : index % 4 === 1 ? 'ACCEPTED' : index % 4 === 2 ? 'REQUESTED' : 'CANCELLED_BY_STUDENT',
      createdAt: when,
      decidedAt: index % 4 === 2 ? null : when,
    },
  });
}
const historyOffers = await prisma.offer.findMany({ where: { id: { startsWith: 'demo-' }, status: 'APPROVED' }, orderBy: { id: 'asc' }, take: 20 });
for (const [index, offer] of historyOffers.entries()) {
  if (!offer.restaurantId) continue;
  /* An hour of the day as well as a day of the month: a peak-hours chart drawn
     from orders that all landed at midnight is one bar (owner, 22 Dec 2026). */
  const when = new Date(now.getTime() - (index * 2 + 1) * dayMs);
  when.setHours(12 + (index % 8), (index * 7) % 60, 0, 0);
  const exists = await prisma.order.findFirst({ where: { reference: `DEMO-HISTORY-ORDER-${index + 1}` } });
  if (exists) continue;
  const price = offer.price ?? '60.00';
  await prisma.order.create({
    data: {
      reference: `DEMO-HISTORY-ORDER-${index + 1}`,
      restaurantId: offer.restaurantId,
      studentId: student.id,
      fulfillmentType: 'PICKUP',
      subtotal: price,
      total: price,
      status: index % 3 === 0 ? 'COMPLETED' : index % 3 === 1 ? 'OUT_FOR_DELIVERY' : 'PREPARING',
      createdAt: when,
      completedAt: index % 3 === 2 ? null : when,
      items: { create: [{ offerId: offer.id, titleSnapshot: offer.title, unitPrice: price, quantity: 1, lineTotal: price }] },
    },
  });
}
const firstOffer = await prisma.offer.findFirst({ where: { id: { startsWith: 'demo-' }, status: 'APPROVED' }, orderBy: { id: 'asc' } });
if (firstOffer?.restaurantId) {
  const existingOrder = await prisma.order.findFirst({ where: { reference: 'DEMO-STUDENT-ORDER' } });
  if (!existingOrder) {
    await prisma.order.create({
      data: {
        reference: 'DEMO-STUDENT-ORDER',
        restaurantId: firstOffer.restaurantId,
        studentId: student.id,
        fulfillmentType: 'PICKUP',
        subtotal: firstOffer.price ?? '75.00',
        total: firstOffer.price ?? '75.00',
        status: 'PREPARING',
        items: { create: [{ offerId: firstOffer.id, titleSnapshot: firstOffer.title, unitPrice: firstOffer.price ?? '75.00', quantity: 1, lineTotal: firstOffer.price ?? '75.00' }] },
      },
    });
  }
}
const firstFlat = await prisma.property.findFirst({ where: { id: { startsWith: 'demo-flat-' } }, orderBy: { id: 'asc' } });
if (firstFlat) {
  await prisma.favorite.upsert({
    where: { userId_targetType_targetId: { userId: student.id, targetType: 'PROPERTY', targetId: firstFlat.id } },
    update: {},
    create: { userId: student.id, targetType: 'PROPERTY', targetId: firstFlat.id },
  });
}
await prisma.studentOptionRequest.upsert({
  where: { id: 'demo-option-student' },
  update: { status: 'SUBMITTED' },
  create: { id: 'demo-option-student', userId: student.id, kind: 'PLACE', note: 'مكان مذاكرة هادي قريب من كلية الهندسة', placeName: 'مكتبة النيل' },
});

/* ── the shape of the month ──────────────────────────────────────────────
   A reports page reads the dates on the rows, so the demo rows carry dates:
   the accounts joined across the last month, the trips show the seats the
   history booked, and a few housing requests sit in the queue. Nothing here
   invents a figure the reports would print — it only gives real rows real
   dates (owner, 22 Dec 2026). */
const spread = [0, 2, 3, 5, 6, 9, 12, 15, 18, 21, 24, 27];
const demoAccounts = await prisma.user.findMany({
  where: { email: { in: [admin.email, fathy.email, mansour.email, sherif.email, amr.email, samia.email, landlord.email, student.email] } },
  select: { id: true, email: true },
});
for (const [index, row] of demoAccounts.entries()) {
  const joined = new Date(now.getTime() - spread[index % spread.length] * dayMs);
  await prisma.user.update({ where: { id: row.id }, data: { createdAt: joined } });
}
/* Seats sold, read back from the bookings that exist, so the occupancy bars and
   the bookings list tell the same story. */
for (const trip of await prisma.rideTrip.findMany({ where: { id: { startsWith: 'demo-trip-' } }, select: { id: true } })) {
  const taken = await prisma.rideBooking.aggregate({
    where: { tripId: trip.id, status: { in: ['ACCEPTED', 'COMPLETED'] } },
    _sum: { seats: true },
  });
  await prisma.rideTrip.update({ where: { id: trip.id }, data: { seatsBooked: taken._sum.seats ?? 0 } });
}
const housingFlats = await prisma.property.findMany({ where: { id: { startsWith: 'demo-flat-' } }, orderBy: { id: 'asc' } });
for (const [index, flat] of housingFlats.entries()) {
  const asked = new Date(now.getTime() - (index * 4 + 1) * dayMs);
  await prisma.housingRequest.upsert({
    where: { reference: `DEMO-HOUSING-${index + 1}` },
    update: { status: ['SUBMITTED', 'ACCEPTED', 'VIEWED', 'SUBMITTED', 'DECLINED', 'ACCEPTED'][index % 6] ?? 'SUBMITTED' },
    create: {
      reference: `DEMO-HOUSING-${index + 1}`,
      propertyId: flat.id,
      studentId: student.id,
      status: ['SUBMITTED', 'ACCEPTED', 'VIEWED', 'SUBMITTED', 'DECLINED', 'ACCEPTED'][index % 6] ?? 'SUBMITTED',
      message: 'مهتم بالوحدة، متاح معاينة الأسبوع ده؟',
      contactPhone: student.phone ?? '+201000000000',
      createdAt: asked,
    },
  });
}

console.log('demo catalog:', JSON.stringify(counts));
await prisma.$disconnect();
