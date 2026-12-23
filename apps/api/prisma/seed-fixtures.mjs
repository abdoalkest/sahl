/**
 * The rows the test suite reads but never creates.
 *
 * The tests are written against a live platform: they pick "the approved offer"
 * or "the published unit" and act on it. On a database built from the
 * migrations there is nothing to pick, so eighteen of them stop with "No record
 * was found". This script puts exactly those rows there, under fixed ids.
 *
 * It is idempotent: every row is upserted by a fixed id, so running it twice
 * changes nothing. The live windows (offer startsAt/endsAt) are moved forward
 * on each run, because an offer that ended yesterday is not a live offer.
 *
 * It refuses to touch a database that is not a fixture database: production by
 * NODE_ENV, and any database that already holds rows it did not create. Pass
 * --allow-existing-data when you mean it on a working database.
 *
 *   node prisma/seed-fixtures.mjs
 *   DATABASE_URL=postgres://…/sahl_ci node prisma/seed-fixtures.mjs
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const env = (() => {
  try {
    return readFileSync(new URL('../.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const fromEnv = (key) => /^([A-Z_]+)=(.*)$/m.exec(env)?.[0]?.startsWith(`${key}=`)
  ? new RegExp(`^${key}=(.*)$`, 'm').exec(env)?.[1]?.trim().replace(/^"|"$/g, '')
  : undefined;

const url = process.env.DATABASE_URL ?? fromEnv('DATABASE_URL');
const adminEmail = process.env.ADMIN_EMAIL ?? fromEnv('ADMIN_EMAIL') ?? 'admin@example.invalid';
const allowExisting = process.argv.includes('--allow-existing-data');

const die = (message) => {
  console.error(`seed-fixtures: ${message}`);
  process.exit(1);
};

/* 1. Never on production. */
if (process.env.NODE_ENV === 'production') {
  die('refusing to run with NODE_ENV=production. The fixtures are demo rows and do not belong on a live database.');
}

const prisma = new PrismaClient({ datasources: { db: { url } } });

const ID = {
  admin: 'fxadmin0001',
  owner: 'fxowner0001',
  cafe: 'fxcafe0001',
  restaurant: 'fxrestaurant0001',
  cafeOffer: 'fxoffercafe0001',
  foodOffer: 'fxofferfood0001',
  flatOwner: 'fxflatowner0001',
  flatOwnerProfile: 'fxflatownerprofile0001',
  property: 'fxproperty0001',
  driver: 'fxdriver0001',
  driverProfile: 'fxdriverprofile0001',
  vehicle: 'fxvehicle0001',
  trip: 'fxtrip0001',
  pStudent: 'fxpersonastudent0001',
  pOwner: 'fxpersonaowner0001',
  pRestaurant: 'fxpersonarestaurant0001',
  pCafe: 'fxpersonacafe0001',
  pDriver: 'fxpersonadriver0001',
  wRestaurant: 'fxwhassanrestaurant',
  wCafe: 'fxwayacafe',
  wOfferKoshary: 'fxwofferkoshary01',
  wOfferTagen: 'fxwoffertagen01',
  wOfferCane: 'fxwoffercane01',
  wOfferCoffee: 'fxwofferoffee01',
  wOfferSandwich: 'fxwoffersandwich1',
  wOfferPending: 'fxwofferpending1',
  wStudy: 'fxwstudyspot01',
  wFlatOne: 'fxwflatone0001',
  wFlatTwo: 'fxwflattwo0001',
  wHousingRequest: 'fxwhousingreq01',
  wThread: 'fxwhousingthread1',
  wTripOne: 'fxwtripone0001',
  wTripTwo: 'fxwttriptwo0001',
  wTripDone: 'fxwtripdone0001',
  wBookingOne: 'fxwbookingone01',
  wBookingDone: 'fxwbookingdone1',
  wOrder: 'fxworder0001',
  wPayOrder: 'fxwpayorder01',
  wPayRide: 'fxwpayride001',
  wReviewDriver: 'fxwreviewdriver1',
  wReviewRest: 'fxwreviewrest01',
  wVerification: 'fxwverifpending1',
  wOption: 'fxwoptionplace01',
  driverRequest: 'fxdriverreq0001',
  flatOwnerRequest: 'fxflatreq0001',
  student: 'fxstudent0001',
};

const FIXTURE_DOMAINS = ['@example.invalid', '@example.com', '@test.local', '@sahl.eg'];

async function guard() {
  /* 2. Never on a database that already holds rows this script did not write. */
  const strangers = await prisma.user.count({
    where: {
      AND: [
        { NOT: { id: { startsWith: 'fx' } } },
        { NOT: { OR: FIXTURE_DOMAINS.map((domain) => ({ email: { endsWith: domain } })) } },
      ],
    },
  });
  if (strangers > 0 && !allowExisting) {
    die(
      `refusing to seed: this database already holds ${strangers} account(s) that are not fixtures. ` +
        'That looks like a working or live database, not a test one. Re-run with --allow-existing-data if you mean it.',
    );
  }
  return strangers;
}

async function showcase() {
  /* The demo world the five personas live in, so no screen opens empty. Every
     row has a fixed id, so a second run changes nothing. This is off unless
     --showcase is passed: the test suite wants the minimum, not a marketplace. */
  const now = new Date();
  const at = (days, hour = 8) => {
    const d = new Date(now.getTime() + days * 24 * 3600_000);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const IMG = {
    food: '/img/home/food-calm-640.webp',
    cafe: '/img/cafes/cafe-1-640.webp',
    cafe2: '/img/cafes/cafe-2-640.webp',
    flat: '/img/home/flat-640.webp',
    arch: '/img/home/arch-calm-640.webp',
    study: '/img/study/study-1-640.webp',
    study2: '/img/study/study-2-640.webp',
  };
  const shop = (id, slug, name, nameEn, businessType, ownerId, logo, cover, description) => ({
    id, ownerId, slug, name, nameEn, businessType, description,
    addressLine: 'شارع البحر، أمام كلية التجارة',
    area: 'سيدي عبد الله', city: 'Tanta', phone: '+20403330000',
    logoUrl: logo, coverImageUrl: cover,
    verificationStatus: 'VERIFIED', isActive: true, approvedAt: now,
  });
  await prisma.restaurant.upsert({
    where: { id: ID.wRestaurant },
    update: { isActive: true },
    create: shop(ID.wRestaurant, 'hassan-el-tahrir', 'مطعم حسن التحرير', 'Hassan El Tahrir', 'RESTAURANT', ID.pRestaurant, IMG.food, IMG.food, 'أكل بيتي طنطاوي، كشري وطواجن، كل يوم من الصبح.'),
  });
  await prisma.restaurant.upsert({
    where: { id: ID.wCafe },
    update: { isActive: true },
    create: shop(ID.wCafe, 'aya-cafe-nil', 'كافيه آية', 'Aya Cafe', 'CAFE', ID.pCafe, IMG.cafe, IMG.cafe2, 'كافيه هادي، واي فاي ومكان مذاكرة، وقهوة على مزاجك.'),
  });

  const offer = (id, restaurantId, businessType, data) => ({
    id, kind: 'FOOD', restaurantId, businessType, city: 'Tanta', area: 'سيدي عبد الله',
    title: data.title, titleEn: data.titleEn, description: data.description, descriptionEn: data.descriptionEn,
    price: data.price, quantityAvailable: data.quantityAvailable,
    preparationMinutes: data.minutes ?? 15,
    pickupEnabled: true, deliveryEnabled: true, deliveryFee: data.deliveryFee ?? 10,
    discountType: data.discountType ?? 'NONE', discountValue: data.discountValue ?? null,
    startsAt: at(-1), endsAt: at(30),
    status: data.status ?? 'APPROVED',
    submittedAt: now, approvedAt: data.status === 'PENDING_APPROVAL' ? null : now,
    approvedById: data.status === 'PENDING_APPROVAL' ? null : ID.admin,
    imageUrl: data.image ?? IMG.food,
  });
  await prisma.offer.upsert({
    where: { id: ID.wOfferKoshary },
    update: { startsAt: at(-1), endsAt: at(30), quantityAvailable: 40 },
    create: offer(ID.wOfferKoshary, ID.wRestaurant, 'RESTAURANT', { title: 'طبق كشري وسط', titleEn: 'Medium kishari plate', description: 'كشري وسط بالصوص والسلطة، يكفي واحد جعان.', descriptionEn: 'A medium kishari plate with sauce and salad.', price: 35, quantityAvailable: 40, minutes: 12 }),
  });
  await prisma.offer.upsert({
    where: { id: ID.wOfferTagen },
    update: { startsAt: at(-1), endsAt: at(30), quantityAvailable: 15 },
    create: offer(ID.wOfferTagen, ID.wRestaurant, 'RESTAURANT', { title: 'طاجن بطاطس باللحمة', titleEn: 'Potato and beef tagine', description: 'طاجن في الفرن، بطاطس ولحمة، مع رز.', descriptionEn: 'An oven tagine with potato and beef, served with rice.', price: 75, quantityAvailable: 15, minutes: 25 }),
  });
  await prisma.offer.upsert({
    where: { id: ID.wOfferCane },
    update: { startsAt: at(-1), endsAt: at(30), quantityAvailable: 0 },
    create: offer(ID.wOfferCane, ID.wRestaurant, 'RESTAURANT', { title: 'كوب عصير قصب', titleEn: 'Sugarcane juice', description: 'قصب طازة معصور في المحل.', descriptionEn: 'Fresh sugarcane juice pressed in the shop.', price: 15, quantityAvailable: 0, minutes: 5 }),
  });
  await prisma.offer.upsert({
    where: { id: ID.wOfferCoffee },
    update: { startsAt: at(-1), endsAt: at(30), quantityAvailable: 60 },
    create: offer(ID.wOfferCoffee, ID.wCafe, 'CAFE', { title: 'قهوة سادة للطلبة', titleEn: 'Plain coffee for students', description: 'قهوة سادة، وخصم ١٠٪ بكود الطالب.', descriptionEn: 'Plain coffee, 10% off with the student code.', price: 25, quantityAvailable: 60, minutes: 6, discountType: 'PERCENTAGE', discountValue: 10, image: IMG.cafe }),
  });
  await prisma.offer.upsert({
    where: { id: ID.wOfferSandwich },
    update: { startsAt: at(-1), endsAt: at(30), quantityAvailable: 25 },
    create: offer(ID.wOfferSandwich, ID.wCafe, 'CAFE', { title: 'ساندوتش جبنة مشوية', titleEn: 'Grilled cheese sandwich', description: 'جبنة مشوية على التوست مع شاي.', descriptionEn: 'Grilled cheese on toast with tea.', price: 30, quantityAvailable: 25, minutes: 10, image: IMG.cafe2 }),
  });
  await prisma.offer.upsert({
    where: { id: ID.wOfferPending },
    update: { startsAt: at(-1), endsAt: at(30) },
    create: offer(ID.wOfferPending, ID.wRestaurant, 'RESTAURANT', { title: 'وجبة فطار كاملة', titleEn: 'Full breakfast', description: 'فول وطعمية وجبنة وعيش بلدي.', descriptionEn: 'Foul, falafel, cheese and baladi bread.', price: 40, quantityAvailable: 30, minutes: 15, status: 'PENDING_APPROVAL' }),
  });

  /* A study spot the cafe keeps for students. */
  await prisma.studySpot.upsert({
    where: { id: ID.wStudy },
    update: { status: 'PUBLISHED' },
    create: {
      id: ID.wStudy, slug: 'aya-cafe-study-corner', ownerId: ID.pCafe,
      name: 'زاوية المذاكرة في كافيه آية', nameEn: 'The study corner at Aya Cafe',
      category: 'QUIET_CAFE', description: 'زاوية هادية في آخر الكافيه، طربيزة كبيرة وواي فاي سريع.',
      addressLine: 'شارع البحر، أمام كلية التجارة', area: 'سيدي عبد الله',
      nearUniversity: true, wifi: true, powerOutlets: true, quiet: true,
      amenities: ['واي فاي', 'كهربا', 'تكييف'], priceFrom: 20, priceNote: 'أقل حاجة ٢٠ جنيه على المشروب',
      status: 'PUBLISHED',
      images: { create: [{ id: 'fxwstudyimg0001', url: IMG.study, alt: 'زاوية مذاكرة هادية', position: 0 }, { id: 'fxwstudyimg0002', url: IMG.study2, alt: 'طربيزة وكرسي', position: 1 }] },
    },
  });

  /* Two live flats for the owner, with images. */
  const flat = (id, data) => ({
    id, ownerProfileId: null, ...data, city: 'Tanta', status: 'AVAILABLE', publishedAt: now,
    images: { create: data.images.map((url, position) => ({ id: `${id}img${position}`, url, alt: data.title, position })) },
  });
  await prisma.property.upsert({
    where: { id: ID.wFlatOne },
    update: { status: 'AVAILABLE', publishedAt: now },
    create: flat(ID.wFlatOne, { ownerProfileId: (await prisma.propertyOwnerProfile.findUniqueOrThrow({ where: { userId: ID.pOwner }, select: { id: true } })).id, title: 'شقة غرفتين مفروشة جنب التجارة', titleEn: 'Furnished two-room flat near Commerce', description: 'شقة مفروشة بالكامل، غرفتين وحمام ومطبخ، الدور الثاني، قريبة من كلية التجارة خمس دقايق مشي.', descriptionEn: 'A fully furnished two-room flat with a bathroom and kitchen, second floor, five minutes from the faculty of commerce.', propertyType: 'FULL_APARTMENT', addressLine: 'شارع سعيد، الدور الثاني', area: 'سيدي عبد الله', monthlyRent: 2800, rooms: 2, bathrooms: 1, areaSqm: 75, furnishing: 'FURNISHED', amenities: ['واي فاي', 'مطبخ', 'غسالة'], images: [IMG.flat] }),
  });
  await prisma.property.upsert({
    where: { id: ID.wFlatTwo },
    update: { status: 'AVAILABLE', publishedAt: now },
    create: flat(ID.wFlatTwo, { ownerProfileId: (await prisma.propertyOwnerProfile.findUniqueOrThrow({ where: { userId: ID.pOwner }, select: { id: true } })).id, title: 'أوضة لطالب في شقة مشتركة', titleEn: 'A room for a student in a shared flat', description: 'أوضة في شقة مشتركة مع طالبين، فيها سرير ودولاب ومكتب، والحمام مشترك.', descriptionEn: 'A room in a shared flat with two students, with a bed, a wardrobe and a desk; the bathroom is shared.', propertyType: 'ROOM', addressLine: 'شارع الجيش، الدور الرابع', area: 'سيدي عبد الله', monthlyRent: 1400, rooms: 1, bathrooms: 1, areaSqm: 20, furnishing: 'SEMI_FURNISHED', amenities: ['سرير', 'دولاب', 'مكتب'], images: [IMG.arch] }),
  });

  /* The student asks to see the first flat; the owner answers. */
  await prisma.housingRequest.upsert({
    where: { id: ID.wHousingRequest },
    update: {},
    create: { id: ID.wHousingRequest, reference: 'SAHL-DEMO-REQ-0001', propertyId: ID.wFlatOne, studentId: ID.pStudent, status: 'SUBMITTED', kind: 'RENT', viewingAt: at(2, 17), message: 'أنا طالب في التجارة وعايز أشوف الشقة بكرة لو ينفع.', contactPhone: '+201000000011' },
  });
  await prisma.housingThread.upsert({
    where: { id: ID.wThread },
    update: { lastMessageAt: now },
    create: {
      id: ID.wThread, propertyId: ID.wFlatOne, studentId: ID.pStudent, ownerUserId: ID.pOwner, lastMessageAt: now,
      messages: { create: [
        { id: 'fxwmsg0001', senderId: ID.pStudent, body: 'الشقة لسه متاحة؟ وأقدر أشوفها بكرة الساعة ٥؟', createdAt: at(-1, 19) },
        { id: 'fxwmsg0002', senderId: ID.pOwner, body: 'متاحة، وخليها بكرة ٥ زي ما تحب. هكون موجود.', createdAt: at(-1, 20), readAt: at(-1, 21) },
      ] },
    },
  });

  /* Two rides coming up, and one that already ran. */
  const driverProfileId = (await prisma.driverProfile.findUniqueOrThrow({ where: { userId: ID.pDriver }, select: { id: true } })).id;
  const vehicleId = (await prisma.vehicle.findFirstOrThrow({ where: { driverProfileId }, select: { id: true } })).id;
  const trip = (id, data) => ({ id, driverProfileId, vehicleId, seatsTotal: 4, seatPrice: 15, description: 'مشوار من الجامعة لميدان الساعة، تكييف ومزيكا هادية.', ...data });
  await prisma.rideTrip.upsert({
    where: { id: ID.wTripOne },
    update: { status: 'PUBLISHED', departAt: at(1, 8) },
    create: trip(ID.wTripOne, { originLabel: 'جامعة طنطا، البوابة الرئيسية', destinationLabel: 'ميدان الساعة', departAt: at(1, 8), seatsBooked: 1, status: 'PUBLISHED', publishedAt: now }),
  });
  await prisma.rideTrip.upsert({
    where: { id: ID.wTripTwo },
    update: { status: 'PUBLISHED', departAt: at(2, 17) },
    create: trip(ID.wTripTwo, { originLabel: 'ميدان الساعة', destinationLabel: 'جامعة طنطا، البوابة الرئيسية', departAt: at(2, 17), seatsBooked: 0, seatPrice: 12, status: 'PUBLISHED', publishedAt: now }),
  });
  await prisma.rideTrip.upsert({
    where: { id: ID.wTripDone },
    update: { status: 'COMPLETED', departAt: at(-2, 8) },
    create: trip(ID.wTripDone, { originLabel: 'جامعة طنطا، البوابة الرئيسية', destinationLabel: 'ميدان الساعة', departAt: at(-2, 8), seatsBooked: 1, status: 'COMPLETED', publishedAt: at(-3) }),
  });
  await prisma.rideBooking.upsert({
    where: { id: ID.wBookingOne },
    update: { status: 'ACCEPTED' },
    create: { id: ID.wBookingOne, reference: 'SAHL-DEMO-RIDE-0001', tripId: ID.wTripOne, studentId: ID.pStudent, seats: 1, totalAmount: 15, status: 'ACCEPTED', decidedAt: at(-1, 12) },
  });
  await prisma.rideBooking.upsert({
    where: { id: ID.wBookingDone },
    update: { status: 'COMPLETED' },
    create: { id: ID.wBookingDone, reference: 'SAHL-DEMO-RIDE-0002', tripId: ID.wTripDone, studentId: ID.pStudent, seats: 1, totalAmount: 15, status: 'COMPLETED', decidedAt: at(-2, 7) },
  });

  /* A finished, paid order at the restaurant. */
  await prisma.order.upsert({
    where: { id: ID.wOrder },
    update: { status: 'COMPLETED' },
    create: {
      id: ID.wOrder, reference: 'SAHL-DEMO-ORDER-0001', restaurantId: ID.wRestaurant, studentId: ID.pStudent,
      fulfillmentType: 'PICKUP', subtotal: 70, deliveryFee: 0, total: 70, currency: 'EGP',
      status: 'COMPLETED', completedAt: at(-1, 14),
      items: { create: [{ id: 'fxworderitem001', offerId: ID.wOfferKoshary, titleSnapshot: 'طبق كشري وسط', unitPrice: 35, quantity: 2, lineTotal: 70 }] },
    },
  });
  await prisma.payment.upsert({
    where: { id: ID.wPayOrder },
    update: { status: 'PAID' },
    create: { id: ID.wPayOrder, reference: 'SAHL-DEMO-PAY-0001', purpose: 'RESTAURANT', amount: 70, currency: 'EGP', method: 'CASH_ON_PICKUP', status: 'PAID', orderId: ID.wOrder, payerId: ID.pStudent, paidAt: at(-1, 14) },
  });
  await prisma.payment.upsert({
    where: { id: ID.wPayRide },
    update: { status: 'PAID' },
    create: { id: ID.wPayRide, reference: 'SAHL-DEMO-PAY-0002', purpose: 'RIDE_BOOKING', amount: 15, currency: 'EGP', method: 'CASH_ON_PICKUP', status: 'PAID', rideBookingId: ID.wBookingDone, payerId: ID.pStudent, paidAt: at(-2, 8) },
  });

  /* The student's two reviews: the driver, and the restaurant. */
  await prisma.review.upsert({
    where: { id: ID.wReviewDriver },
    update: { status: 'PUBLISHED' },
    create: { id: ID.wReviewDriver, authorId: ID.pStudent, targetType: 'TRIP', targetId: ID.wTripDone, rating: 5, comment: 'كريم وصل في ميعاده بالظبط، والعربية نضيفة والتكييف شغال.', status: 'PUBLISHED', sourceType: 'RIDE_BOOKING', sourceId: ID.wBookingDone },
  });
  await prisma.review.upsert({
    where: { id: ID.wReviewRest },
    update: { status: 'PUBLISHED' },
    create: { id: ID.wReviewRest, authorId: ID.pStudent, targetType: 'RESTAURANT', targetId: ID.wRestaurant, rating: 4, comment: 'الكشري حلو والكمية كويسة، بس الاستلام اتأخر خمس دقايق.', status: 'PUBLISHED', sourceType: 'ORDER', sourceId: ID.wOrder },
  });

  /* Two decisions waiting for the desk, so the queues are not zero. */
  await prisma.verificationRequest.upsert({
    where: { id: ID.wVerification },
    update: { status: 'PENDING_REVIEW' },
    create: { id: ID.wVerification, userId: ID.pDriver, role: 'DRIVER', status: 'PENDING_REVIEW', submittedAt: at(-1, 11) },
  });
  await prisma.studentOptionRequest.upsert({
    where: { id: ID.wOption },
    update: { status: 'SUBMITTED' },
    create: { id: ID.wOption, userId: ID.pStudent, kind: 'PLACE', status: 'SUBMITTED', note: 'فيه مكان مذاكرة هادي جنب كلية الحقوق، يستاهل يبقى على المنصة.' },
  });

  const counts = {
    shops: await prisma.restaurant.count({ where: { id: { startsWith: 'fxw' } } }),
    offers: await prisma.offer.count({ where: { id: { startsWith: 'fxw' } } }),
    flats: await prisma.property.count({ where: { id: { startsWith: 'fxw' } } }),
    rides: await prisma.rideTrip.count({ where: { id: { startsWith: 'fxw' } } }),
    studies: await prisma.studySpot.count({ where: { id: { startsWith: 'fxw' } } }),
    orders: await prisma.order.count({ where: { id: { startsWith: 'fxw' } } }),
    reviews: await prisma.review.count({ where: { id: { startsWith: 'fxw' } } }),
  };
  console.log(`seed-fixtures showcase: ${counts.shops} shops, ${counts.offers} offers, ${counts.flats} flats, ${counts.rides} rides, ${counts.studies} study spot, ${counts.orders} order, ${counts.reviews} reviews`);
}


/** Takes the demo world back out, in the order the foreign keys allow. Every
 *  showcase row id starts with `fxw`, so nothing else is touched. */
async function removeShowcase() {
  const where = { id: { startsWith: 'fxw' } };
  const counts = {};
  const drop = async (name, fn) => { counts[name] = (await fn()).count; };
  await drop('reviews', () => prisma.review.deleteMany({ where }));
  await drop('payments', () => prisma.payment.deleteMany({ where }));
  await drop('orderItems', () => prisma.orderItem.deleteMany({ where }));
  await drop('orders', () => prisma.order.deleteMany({ where }));
  await drop('bookings', () => prisma.rideBooking.deleteMany({ where }));
  await drop('trips', () => prisma.rideTrip.deleteMany({ where }));
  await drop('cars', () => prisma.vehicle.deleteMany({ where }));
  await drop('messages', () => prisma.housingMessage.deleteMany({ where }));
  await drop('threads', () => prisma.housingThread.deleteMany({ where }));
  await drop('requests', () => prisma.housingRequest.deleteMany({ where }));
  await drop('propertyImages', () => prisma.propertyImage.deleteMany({ where }));
  await drop('properties', () => prisma.property.deleteMany({ where }));
  await drop('studyImages', () => prisma.studySpotImage.deleteMany({ where }));
  await drop('studySpots', () => prisma.studySpot.deleteMany({ where }));
  await drop('offers', () => prisma.offer.deleteMany({ where }));
  await drop('shops', () => prisma.restaurant.deleteMany({ where }));
  await drop('verifications', () => prisma.verificationRequest.deleteMany({ where }));
  await drop('options', () => prisma.studentOptionRequest.deleteMany({ where }));
  console.log(`seed-fixtures: demo world removed (${Object.entries(counts).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing was there'})`);
}

const now = new Date();
const inDays = (days) => new Date(now.getTime() + days * 24 * 3600_000);

async function main() {
  const strangers = await guard();
  const verifiedAt = now;
  const passwordHash = 'fixture-row-not-a-login';

  /* ci-seed may have created the same address first under its own id. The
     fixtures then have to adopt that row instead of colliding with it, so the
     two seeders can run in either order. */
  const upsertUser = async (id, data) => {
    const existing = await prisma.user.findUnique({ where: { email: data.email }, select: { id: true } });
    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: { role: data.role, ...(data.avatarUrl ? { avatarUrl: data.avatarUrl } : {}) },
      });
      return existing.id;
    }
    await prisma.user.create({ data: { id, ...user(data) } });
    return id;
  };

  const user = (data) => ({
    email: data.email,
    phone: data.phone,
    fullName: data.fullName,
    fullNameEn: data.fullNameEn ?? null,
    role: data.role,
    status: 'ACTIVE',
    passwordHash,
    emailVerifiedAt: verifiedAt,
    phoneVerifiedAt: verifiedAt,
  });

  /* The desk account the tests act as. It is the same address the API uses. */
  await upsertUser(ID.admin, { email: adminEmail, phone: '+201000000001', fullName: 'مسؤول المنصة', fullNameEn: 'Platform desk', role: 'ADMIN' });

  /* A restaurant owner with both kinds of shop: the tests pick a cafe for the
     code flow and a restaurant for stock and price. */
  await upsertUser(ID.owner, { email: 'ahmed.fathy@sahl.eg', phone: '+201000000002', fullName: 'أحمد فتحي', fullNameEn: 'Ahmed Fathy', role: 'RESTAURANT_OWNER' });

  const shop = (id, slug, name, nameEn, businessType, description) => ({
    ownerId: ID.owner,
    slug,
    name,
    nameEn,
    businessType,
    description,
    addressLine: 'شارع البحر، أمام كلية التجارة',
    area: 'سيدي عبد الله',
    city: 'Tanta',
    phone: '+20403330000',
    verificationStatus: 'VERIFIED',
    isActive: true,
    approvedAt: verifiedAt,
  });

  await prisma.restaurant.upsert({
    where: { id: ID.cafe },
    update: { isActive: true, verificationStatus: 'VERIFIED' },
    create: { id: ID.cafe, ...shop(ID.cafe, 'cafe-el-nil', 'كافيه النيل', 'El Nil Cafe', 'CAFE', 'كافيه هادي على النيل، واي فاي وقهوة سادة.') },
  });
  await prisma.restaurant.upsert({
    where: { id: ID.restaurant },
    update: { isActive: true, verificationStatus: 'VERIFIED' },
    create: { id: ID.restaurant, ...shop(ID.restaurant, 'kishari-el-nil', 'كشري النيل', 'Kishari El Nil', 'RESTAURANT', 'كشري على الطريقة الطنطاوية، أكل بيتي طازة كل يوم.') },
  });

  const offer = (id, restaurantId, businessType, data) => ({
    kind: 'FOOD',
    restaurantId,
    businessType,
    title: data.title,
    titleEn: data.titleEn,
    description: data.description,
    descriptionEn: data.descriptionEn,
    discountType: data.discountType ?? 'NONE',
    discountValue: data.discountValue ?? null,
    price: data.price,
    quantityAvailable: data.quantityAvailable,
    preparationMinutes: data.preparationMinutes,
    pickupEnabled: true,
    deliveryEnabled: true,
    deliveryFee: data.deliveryFee ?? 10,
    startsAt: inDays(-1),
    endsAt: inDays(30),
    status: 'APPROVED',
    submittedAt: verifiedAt,
    approvedAt: verifiedAt,
    approvedById: ID.admin,
    city: 'Tanta',
    area: 'سيدي عبد الله',
  });

  /* A live cafe offer, for the student code. */
  await prisma.offer.upsert({
    where: { id: ID.cafeOffer },
    update: { startsAt: inDays(-1), endsAt: inDays(30), status: 'APPROVED', quantityAvailable: 50, imageUrl: '/img/cafes/cafe-1-640.webp' },
    create: {
      id: ID.cafeOffer,
      ...offer(ID.cafeOffer, ID.cafe, 'CAFE', {
        title: 'خصم الطلبة على القهوة',
        titleEn: 'Student discount on coffee',
        description: '١٠٪ على أي مشروب للطلبة بكود الطالب.',
        descriptionEn: '10% off any drink for students with the student code.',
        discountType: 'PERCENTAGE',
        discountValue: 10,
        imageUrl: '/img/cafes/cafe-1-640.webp',
        price: 35,
        quantityAvailable: 50,
        preparationMinutes: 8,
        deliveryFee: 10,
      }),
    },
  });

  /* A live food offer with stock, for the stock and price tests. */
  await prisma.offer.upsert({
    where: { id: ID.foodOffer },
    update: { startsAt: inDays(-1), endsAt: inDays(30), status: 'APPROVED', quantityAvailable: 20, imageUrl: '/img/home/food-calm-640.webp' },
    create: {
      id: ID.foodOffer,
      ...offer(ID.foodOffer, ID.restaurant, 'RESTAURANT', {
        title: 'طبق كشري كبير',
        titleEn: 'Large kishari plate',
        description: 'طبق كشري كبير مع السلطة والصوص.',
        descriptionEn: 'A large kishari plate with salad and sauce.',
        imageUrl: '/img/home/food-calm-640.webp',
        price: 45,
        quantityAvailable: 20,
        preparationMinutes: 15,
        deliveryFee: 10,
      }),
    },
  });

  /* A property owner with one live flat, for the housing flows. */
  await upsertUser(ID.flatOwner, { email: 'owner.flat@sahl.eg', phone: '+201000000003', fullName: 'محمود السيد', fullNameEn: 'Mahmoud El Sayed', role: 'PROPERTY_OWNER' });
  await prisma.propertyOwnerProfile.upsert({
    where: { id: ID.flatOwnerProfile },
    update: {},
    create: { id: ID.flatOwnerProfile, userId: ID.flatOwner, city: 'Tanta', contactWhatsapp: '+201000000003' },
  });
  await prisma.property.upsert({
    where: { id: ID.property },
    update: { status: 'AVAILABLE', publishedAt: verifiedAt },
    create: {
      id: ID.property,
      ownerProfileId: ID.flatOwnerProfile,
      title: 'شقة غرفتين جنب جامعة طنطا',
      titleEn: 'Two-room flat next to Tanta University',
      description: 'شقة مفروشة، غرفتين، قريبة من كلية التجارة، فيها مطبخ وحمام.',
      descriptionEn: 'A furnished two-room flat near the faculty of commerce, with a kitchen and a bathroom.',
      propertyType: 'FULL_APARTMENT',
      addressLine: 'شارع سعيد، الدور الثالث',
      area: 'سيدي عبد الله',
      city: 'Tanta',
      monthlyRent: 2500,
      rooms: 2,
      bathrooms: 1,
      areaSqm: 70,
      furnishing: 'FURNISHED',
      amenities: ['واي فاي', 'مطبخ', 'غسالة'],
      nearUniversity: true,
      status: 'AVAILABLE',
      publishedAt: verifiedAt,
    },
  });

  await prisma.propertyImage.upsert({
    where: { id: 'fxpropertyimg01' },
    update: {},
    create: { id: 'fxpropertyimg01', propertyId: ID.property, url: '/img/home/flat-640.webp', alt: 'شقة غرفتين مفروشة', position: 0 },
  });

  /* A verified driver with a verified car, for the ride flows. */
  await upsertUser(ID.driver, { email: 'driver.sahl@sahl.eg', phone: '+201000000004', fullName: 'كريم عبد العال', fullNameEn: 'Karim Abdel Aal', role: 'DRIVER' });
  await prisma.driverProfile.upsert({
    where: { id: ID.driverProfile },
    update: {},
    create: { id: ID.driverProfile, userId: ID.driver, city: 'Tanta', contactWhatsapp: '+201000000004' },
  });
  await prisma.vehicle.upsert({
    where: { id: ID.vehicle },
    update: { status: 'VERIFIED' },
    create: { id: ID.vehicle, driverProfileId: ID.driverProfile, make: 'فيات', model: 'شاهين', year: 2012, plateNumber: 'SAHL-1234', color: 'أبيض', seats: 4, status: 'VERIFIED' },
  });

  /* The public catalogue only shows a driver or a landlord the desk has
     verified, so the fixtures carry the decision the desk would have made. */
  await prisma.verificationRequest.upsert({
    where: { id: ID.driverRequest },
    update: { status: 'VERIFIED' },
    create: {
      id: ID.driverRequest,
      userId: ID.driver,
      role: 'DRIVER',
      status: 'VERIFIED',
      submittedAt: verifiedAt,
      reviewedById: ID.admin,
      reviewedAt: verifiedAt,
      decidedAt: verifiedAt,
      decisionReason: 'الرخصة والبطاقة واضحة.',
    },
  });
  await prisma.verificationRequest.upsert({
    where: { id: ID.flatOwnerRequest },
    update: { status: 'VERIFIED' },
    create: {
      id: ID.flatOwnerRequest,
      userId: ID.flatOwner,
      role: 'PROPERTY_OWNER',
      status: 'VERIFIED',
      submittedAt: verifiedAt,
      reviewedById: ID.admin,
      reviewedAt: verifiedAt,
      decidedAt: verifiedAt,
      decisionReason: 'عقد الملكية واضح.',
    },
  });

  /* A ride on the board, for the journey test: a student has to be able to book
     a seat on something. Published, leaving tomorrow morning. */
  await prisma.rideTrip.upsert({
    where: { id: ID.trip },
    update: { status: 'PUBLISHED', departAt: inDays(1) },
    create: {
      id: ID.trip,
      driverProfileId: ID.driverProfile,
      vehicleId: ID.vehicle,
      originLabel: 'جامعة طنطا، البوابة الرئيسية',
      destinationLabel: 'ميدان الساعة',
      departAt: inDays(1),
      seatsTotal: 4,
      seatsBooked: 0,
      seatPrice: 15,
      description: 'مشوار كل يوم الصبح من الجامعة لميدان الساعة.',
      status: 'PUBLISHED',
      publishedAt: verifiedAt,
    },
  });

  /* A student, for the flows that need a plain student account. */
  await upsertUser(ID.student, { email: 'student.sahl@sahl.eg', phone: '+201000000005', fullName: 'منة الله سامي', fullNameEn: 'Mennah Allah Samy', role: 'STUDENT' });

  /* The walkthrough personas. One fixed account per role, created once here so
     a walk never registers a new account and leaves it behind. The names are
     the names a real Tanta account would carry. */
  /* A provider cannot publish anything without a profile photo, and these
     personas are providers the desk has already verified: they carry the
     photo the same way a real one would, so the demo is not stuck on a rule
     that exists on purpose. */
  const PERSONA_PHOTO = '/img/home/campus-640.webp';
  const persona = (id, email, phone, fullName, fullNameEn, role) =>
    upsertUser(id, {
      email,
      phone,
      fullName,
      fullNameEn,
      role,
      ...(role === 'STUDENT' ? {} : { avatarUrl: PERSONA_PHOTO }),
    });
  await persona(ID.pStudent, 'student@example.com', '+201000000011', 'منة الله سامي', 'Mennah Allah Samy', 'STUDENT');
  await persona(ID.pOwner, 'owner@example.com', '+201000000012', 'محمود عبد الرحمن السيد', 'Mahmoud Abdelrahman El Sayed', 'PROPERTY_OWNER');
  await persona(ID.pRestaurant, 'restaurant@example.com', '+201000000013', 'حسن فتحي عبد العال', 'Hassan Fathy Abdel Aal', 'RESTAURANT_OWNER');
  await persona(ID.pCafe, 'cafe@example.com', '+201000000014', 'آية محروس إبراهيم', 'Aya Mahrous Ibrahim', 'RESTAURANT_OWNER');
  await persona(ID.pDriver, 'driver@example.com', '+201000000015', 'كريم عبد العال', 'Karim Abdel Aal', 'DRIVER');
  await prisma.driverProfile.upsert({ where: { userId: ID.pDriver }, update: {}, create: { userId: ID.pDriver, city: 'Tanta' } });
  await prisma.propertyOwnerProfile.upsert({ where: { userId: ID.pOwner }, update: {}, create: { userId: ID.pOwner, city: 'Tanta', contactWhatsapp: '+201000000012' } });
  /* The public catalogue only shows a landlord or a driver the desk has
     verified, so the personas carry that decision too. */
  for (const [id, userId, role] of [['fxwverifowner01', ID.pOwner, 'PROPERTY_OWNER'], ['fxwverifdriver1', ID.pDriver, 'DRIVER']]) {
    await prisma.verificationRequest.upsert({
      where: { id },
      update: { status: 'VERIFIED' },
      create: { id, userId, role, status: 'VERIFIED', submittedAt: verifiedAt, reviewedById: ID.admin, reviewedAt: verifiedAt, decidedAt: verifiedAt, decisionReason: 'المستندات واضحة.' },
    });
  }
  await prisma.vehicle.upsert({
    where: { id: 'fxwvehicle0001' },
    update: { status: 'VERIFIED' },
    create: { id: 'fxwvehicle0001', driverProfileId: (await prisma.driverProfile.findUniqueOrThrow({ where: { userId: ID.pDriver }, select: { id: true } })).id, make: 'هيونداي', model: 'إلنترا', year: 2019, plateNumber: 'TNT-4821', color: 'فضي', seats: 4, status: 'VERIFIED' },
  });

  const counts = {
    users: await prisma.user.count({ where: { id: { startsWith: 'fx' } } }),
    restaurants: await prisma.restaurant.count({ where: { id: { startsWith: 'fx' } } }),
    offers: await prisma.offer.count({ where: { id: { startsWith: 'fx' } } }),
    properties: await prisma.property.count({ where: { id: { startsWith: 'fx' } } }),
    vehicles: await prisma.vehicle.count({ where: { id: { startsWith: 'fx' } } }),
    trips: await prisma.rideTrip.count({ where: { id: { startsWith: 'fx' } } }),
  };
  if (process.argv.includes('--remove')) { await removeShowcase(); return; }
  if (process.argv.includes('--showcase')) await showcase();
  console.log(
    `seed-fixtures: ${counts.users} accounts, ${counts.restaurants} shops, ${counts.offers} live offers, ` +
      `${counts.properties} property, ${counts.vehicles} car, ${counts.trips} ride${strangers ? ` (database already held ${strangers} other account(s))` : ''}`,
  );
}

try {
  await main();
} catch (error) {
  console.error('seed-fixtures failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
