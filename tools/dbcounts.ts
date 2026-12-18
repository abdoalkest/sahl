import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const env = readFileSync('apps/api/.env', 'utf8');
const url = /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
if (!url) throw new Error('no DATABASE_URL');
const prisma = new PrismaClient({ datasources: { db: { url } } });

(async () => {
  const models = ['user','studentProfile','driverProfile','propertyOwnerProfile','verificationRequest','verificationDocument','vehicle','rideTrip','rideBooking','rideBookingStatusEvent','property','propertyImage','housingRequest','studySpot','restaurant','offer','offerCategory','order','orderItem','orderStatusEvent','payment','review','notification','complaint','auditLog','favorite'];

  const out: Record<string, number> = {};
  for (const m of models) {
    // @ts-ignore
    out[m] = await (prisma as any)[m].count();
  }
  console.log(JSON.stringify(out, null, 1));

  const users = await prisma.user.findMany({ select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, createdAt: true } });
  console.log('USERS');
  for (const u of users) console.log([u.role, u.status, u.fullName, u.email ?? '-', u.phone ?? '-', u.id].join(' | '));

  const vr = await prisma.verificationRequest.findMany({ select: { id: true, userId: true, role: true, status: true, createdAt: true } });
  console.log('VERIF', JSON.stringify(vr, null, 0));

  const trips = await prisma.rideTrip.findMany({ select: { id: true, driverProfileId: true, originLabel: true, destinationLabel: true, departAt: true, seatsBooked: true, seatsTotal: true, seatPrice: true, status: true } });
  console.log('TRIPS', JSON.stringify(trips.map(t=>({...t, seatPrice: t.seatPrice.toString(), departAt: t.departAt.toISOString()})), null, 0));

  const bk = await prisma.rideBooking.findMany({ select: { id: true, reference: true, tripId: true, studentId: true, seats: true, totalAmount: true, status: true } });
  console.log('BOOKINGS', JSON.stringify(bk.map(b=>({...b, totalAmount: b.totalAmount.toString()})), null, 0));

  const props = await prisma.property.findMany({ select: { id: true, ownerProfileId: true, title: true, area: true, city: true, monthlyRent: true, status: true } });
  console.log('PROPS', JSON.stringify(props.map(p=>({...p, monthlyRent: p.monthlyRent.toString()})), null, 0));

  const hr = await prisma.housingRequest.findMany({ select: { id: true, reference: true, propertyId: true, studentId: true, status: true } });
  console.log('HOUSING', JSON.stringify(hr, null, 0));

  const rest = await prisma.restaurant.findMany({ select: { id: true, ownerId: true, name: true, area: true, isActive: true, status: true } });
  console.log('RESTAURANTS', JSON.stringify(rest, null, 0));

  const offers = await prisma.offer.findMany({ select: { id: true, restaurantId: true, title: true, price: true, status: true, quantityAvailable: true } });
  console.log('OFFERS', JSON.stringify(offers.map(o=>({...o, price: o.price.toString()})), null, 0));

  const orders = await prisma.order.findMany({ select: { id: true, reference: true, restaurantId: true, studentId: true, total: true, status: true, fulfillmentType: true, createdAt: true } });
  console.log('ORDERS', JSON.stringify(orders.map(o=>({...o, total: o.total.toString(), createdAt: o.createdAt.toISOString()})), null, 0));

  await prisma.$disconnect();

})().catch((e) => { console.error(e); process.exit(1); });
