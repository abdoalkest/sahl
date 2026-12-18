// Real rows for the student dashboard walkthrough. Everything here goes into
// the same tables the product writes to, through the same Prisma client, so the
// dashboard is reading rows, not fixtures. Re-running it is safe: it reuses the
// account and the rides it created last time.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');

const env = Object.fromEntries(
  readFileSync(new URL('../apps/api/.env', import.meta.url), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && line.includes('='))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, '')];
    }),
);

const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });

const API = process.env.API ?? 'http://127.0.0.1:5173/api/v1';
const STAMP = 'dash';
const PASSWORD = 'Tanta2026student';

async function register(body) {
  const response = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (response.status === 201) return response.json();
  const text = await response.text();
  if (response.status === 409) return null;
  throw new Error(`register failed ${response.status}: ${text}`);
}

async function ensureUser(spec) {
  await register(spec);
  const user = await prisma.user.findUnique({ where: { email: spec.email } });
  if (!user) throw new Error(`no user for ${spec.email}`);
  return user;
}

function daysFromNow(days, hour, minute) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, minute, 0, 0);
  return date;
}

async function main() {
  const student = await ensureUser({
    role: 'STUDENT',
    fullName: 'يوسف عبد الرحمن',
    email: `student.${STAMP}@example.test`,
    phone: '01115050089',
    password: PASSWORD,
    locale: 'AR',
    university: 'جامعة طنطا',
    faculty: 'كلية الهندسة',
    academicYear: 'السنة الثالثة',
    studentNumber: '20261184',
    city: 'Tanta',
  });
  const driver = await ensureUser({
    role: 'DRIVER',
    fullName: 'محمود السيد',
    email: `driver.${STAMP}@example.test`,
    phone: '01225050089',
    password: PASSWORD,
    locale: 'AR',
    city: 'Tanta',
  });
  const owner = await ensureUser({
    role: 'PROPERTY_OWNER',
    fullName: 'سامية عبد الحميد',
    email: `owner.${STAMP}@example.test`,
    phone: '01285050089',
    password: PASSWORD,
    locale: 'AR',
    city: 'Tanta',
  });
  const restaurateur = await ensureUser({
    role: 'RESTAURANT_OWNER',
    fullName: 'أحمد فتحي',
    email: `koshary.${STAMP}@example.test`,
    phone: '01005050089',
    password: PASSWORD,
    locale: 'AR',
    businessName: 'كشري النيل',
    businessType: 'RESTAURANT',
    area: 'El Geish',
    addressLine: '١٢ شارع البحر، طنطا',
    businessPhone: '0403335555',
  });

  const driverProfile =
    (await prisma.driverProfile.findUnique({ where: { userId: driver.id } })) ??
    (await prisma.driverProfile.create({ data: { userId: driver.id, city: 'Tanta' } }));
  const vehicle =
    (await prisma.vehicle.findFirst({ where: { driverProfileId: driverProfile.id } })) ??
    (await prisma.vehicle.create({
      data: {
        driverProfileId: driverProfile.id,
        make: 'تويوتا',
        model: 'هايس',
        year: 2019,
        plateNumber: 'ط ن ٤٨٢١',
        color: 'أبيض',
        seats: 14,
        status: 'VERIFIED',
      },
    }));

  const ownerProfile =
    (await prisma.propertyOwnerProfile.findUnique({ where: { userId: owner.id } })) ??
    (await prisma.propertyOwnerProfile.create({ data: { userId: owner.id, city: 'Tanta' } }));

  // Two rides the student is booked on, and one property they asked about.
  const tripSpecs = [
    { origin: 'طنطا', destination: 'جامعة طنطا', depart: daysFromNow(1, 7, 40), seats: 14, price: '25.00', booked: 1 },
    { origin: 'جامعة طنطا', destination: 'المحلة الكبرى', depart: daysFromNow(3, 14, 30), seats: 14, price: '30.00', booked: 1 },
  ];
  const trips = [];
  for (const spec of tripSpecs) {
    let trip = await prisma.rideTrip.findFirst({
      where: { driverProfileId: driverProfile.id, originLabel: spec.origin, destinationLabel: spec.destination },
    });
    if (!trip) {
      trip = await prisma.rideTrip.create({
        data: {
          driverProfileId: driverProfile.id,
          vehicleId: vehicle.id,
          originLabel: spec.origin,
          destinationLabel: spec.destination,
          departAt: spec.depart,
          seatsTotal: spec.seats,
          seatsBooked: spec.booked,
          seatPrice: spec.price,
          status: 'PUBLISHED',
          publishedAt: new Date(),
        },
      });
    }
    trips.push({ trip, spec });
  }

  // A second student, so the driver always has a request waiting to answer.
  const second = await ensureUser({
    role: 'STUDENT',
    fullName: 'منة الله رمضان',
    email: `student2.${STAMP}@example.test`,
    phone: '01555050089',
    password: PASSWORD,
    locale: 'AR',
    university: 'جامعة طنطا',
    faculty: 'كلية الصيدلة',
    academicYear: 'السنة الثانية',
    studentNumber: '20263310',
    city: 'Tanta',
  });
  await prisma.user.update({
    where: { id: second.id },
    data: { emailVerifiedAt: second.emailVerifiedAt ?? new Date(), phoneVerifiedAt: second.phoneVerifiedAt ?? new Date() },
  });
  const waitingForDriver = await prisma.rideBooking.count({
    where: { status: 'REQUESTED', trip: { driverProfileId: driverProfile.id } },
  });
  if (waitingForDriver === 0) {
    // A third ride, so a fresh request never collides with an answered one.
    let third = await prisma.rideTrip.findFirst({
      where: { driverProfileId: driverProfile.id, originLabel: 'طنطا', destinationLabel: 'كفر الزيات' },
    });
    if (!third) {
      third = await prisma.rideTrip.create({
        data: {
          driverProfileId: driverProfile.id,
          vehicleId: vehicle.id,
          originLabel: 'طنطا',
          destinationLabel: 'كفر الزيات',
          departAt: daysFromNow(2, 9, 15),
          seatsTotal: 14,
          seatPrice: '20.00',
          status: 'PUBLISHED',
          publishedAt: new Date(),
        },
      });
    }
    await prisma.rideBooking.create({
      data: {
        reference: `RB-DASH-${String(Date.now()).slice(-4)}`,
        tripId: third.id,
        studentId: second.id,
        seats: 1,
        totalAmount: '20.00',
        status: 'REQUESTED',
        note: 'محتاج أرجع بدري، لو ينفع.',
      },
    });
  }

  const existingBookings = await prisma.rideBooking.count({ where: { studentId: student.id } });
  if (existingBookings === 0) {
    await prisma.rideBooking.create({
      data: {
        reference: 'RB-DASH-0001',
        tripId: trips[0].trip.id,
        studentId: student.id,
        seats: 1,
        totalAmount: '25.00',
        status: 'ACCEPTED',
        decidedAt: new Date(),
      },
    });
    await prisma.rideBooking.create({
      data: {
        reference: 'RB-DASH-0002',
        tripId: trips[1].trip.id,
        studentId: student.id,
        seats: 1,
        totalAmount: '30.00',
        status: 'REQUESTED',
      },
    });
  }

  let property = await prisma.property.findFirst({ where: { ownerProfileId: ownerProfile.id } });
  if (!property) {
    property = await prisma.property.create({
      data: {
        ownerProfileId: ownerProfile.id,
        title: 'شقة مفروشة على شارع الجيش',
        description: 'شقة قريبة من الجامعة، غرفتين ومطبخ.',
        propertyType: 'FULL_APARTMENT',
        addressLine: '٨ شارع الجيش',
        area: 'El Geish',
        city: 'Tanta',
        monthlyRent: '3200.00',
        rooms: 2,
        bathrooms: 1,
        areaSqm: '85.00',
        furnishing: 'FURNISHED',
        amenities: ['wifi', 'washing_machine'],
        nearUniversity: true,
        status: 'AVAILABLE',
        publishedAt: new Date(),
      },
    });
  }
  const housingCount = await prisma.housingRequest.count({ where: { studentId: student.id } });
  if (housingCount === 0) {
    await prisma.housingRequest.create({
      data: {
        reference: 'HR-DASH-0001',
        propertyId: property.id,
        studentId: student.id,
        status: 'SUBMITTED',
        message: 'محتاج أسكن من أول الترم التاني.',
        contactPhone: '01115050089',
      },
    });
  }

  let restaurant = await prisma.restaurant.findFirst({ where: { ownerId: restaurateur.id } });
  if (!restaurant) {
    restaurant = await prisma.restaurant.create({
      data: {
        ownerId: restaurateur.id,
        name: 'كشري النيل',
        slug: `koshary-el-nile-${STAMP}`,
        businessType: 'RESTAURANT',
        description: 'كشري وطواجن.',
        addressLine: '١٢ شارع البحر، طنطا',
        area: 'El Geish',
        city: 'Tanta',
        phone: '0403335555',
        verificationStatus: 'VERIFIED',
        isActive: true,
        approvedAt: new Date(),
      },
    });
  }
  let offer = await prisma.offer.findFirst({ where: { restaurantId: restaurant.id } });
  if (!offer) {
    offer = await prisma.offer.create({
      data: {
        kind: 'FOOD',
        businessType: 'RESTAURANT',
        restaurantId: restaurant.id,
        title: 'وجبة كشري وسط',
        description: 'كشري وسط مع سلطة وطحينة.',
        price: '45.00',
        status: 'APPROVED',
        pickupEnabled: true,
        deliveryEnabled: true,
        deliveryFee: '10.00',
        preparationMinutes: 20,
        quantityAvailable: 40,
        startsAt: new Date(),
        endsAt: daysFromNow(30, 23, 59),
        approvedAt: new Date(),
      },
    });
  }
  const orderCount = await prisma.order.count({ where: { studentId: student.id } });
  if (orderCount === 0) {
    await prisma.order.create({
      data: {
        reference: 'OR-DASH-0001',
        restaurantId: restaurant.id,
        studentId: student.id,
        fulfillmentType: 'PICKUP',
        subtotal: '90.00',
        deliveryFee: '0.00',
        total: '90.00',
        status: 'PREPARING',
        items: {
          create: [
            { offerId: offer.id, titleSnapshot: 'وجبة كشري وسط', unitPrice: '45.00', quantity: 2, lineTotal: '90.00' },
          ],
        },
      },
    });
  }

  const noteCount = await prisma.notification.count({ where: { userId: student.id } });
  if (noteCount === 0) {
    await prisma.notification.createMany({
      data: [
        {
          userId: student.id,
          type: 'RIDE',
          titleAr: 'السائق قبل حجزك',
          titleEn: 'The driver accepted your booking',
          bodyAr: 'محمود السيد قبل مقعدك على رحلة بكرة ٧:٤٠ صباحًا من طنطا لجامعة طنطا.',
          bodyEn: 'Mahmoud accepted your seat on tomorrow’s 7:40 ride from Tanta to the university.',
        },
        {
          userId: student.id,
          type: 'HOUSING',
          titleAr: 'طلب السكن وصل لصاحب العقار',
          titleEn: 'Your housing request reached the owner',
          bodyAr: 'صاحبة الشقة على شارع الجيش شافت طلبك، والرد بيوصلك هنا.',
          bodyEn: 'The owner of the flat on El Geish street has your request; the answer arrives here.',
        },
        {
          userId: student.id,
          type: 'OFFER',
          titleAr: 'طلبك بيتجهز',
          titleEn: 'Your order is being prepared',
          bodyAr: 'كشري النيل بدأ يجهز طلبك، والميعاد المتوقع ٢٠ دقيقة.',
          bodyEn: 'Koshary El Nile started on your order; about 20 minutes.',
          readAt: new Date(),
        },
      ],
    });
  }

  // The walkthrough account is confirmed, the way a student's would be after
  // they answer the two codes.
  const studentAccount = await prisma.user.update({
    where: { id: student.id },
    data: { emailVerifiedAt: student.emailVerifiedAt ?? new Date(), phoneVerifiedAt: student.phoneVerifiedAt ?? new Date() },
  });
  console.log(
    JSON.stringify(
      {
        ok: true,
        student: { email: studentAccount.email, id: studentAccount.id },
        counts: {
          bookings: await prisma.rideBooking.count({ where: { studentId: student.id } }),
          housing: await prisma.housingRequest.count({ where: { studentId: student.id } }),
          orders: await prisma.order.count({ where: { studentId: student.id } }),
          notifications: await prisma.notification.count({ where: { userId: student.id } }),
        },
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
