import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
(async () => {
const env = readFileSync('apps/api/.env', 'utf8');
const url = /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url: url! } } });
const orders = await prisma.order.findMany({ include: { items: true } });
for (const o of orders) console.log('ORDER', o.reference, o.status, o.total.toString(), o.fulfillmentType, o.createdAt.toISOString(), 'items:', JSON.stringify(o.items.map(i=>({t:i.titleSnapshot,q:i.quantity,u:i.unitPrice.toString(),line:i.lineTotal.toString()}))));
const [students, drivers, owners, restaurants, offers, trips, bookings, props, housing, ordersN] = await Promise.all([
  prisma.user.count({ where: { role: 'STUDENT' } }),
  prisma.user.count({ where: { role: 'DRIVER' } }),
  prisma.user.count({ where: { role: 'PROPERTY_OWNER' } }),
  prisma.restaurant.count(),
  prisma.offer.count(),
  prisma.rideTrip.count(),
  prisma.rideBooking.count(),
  prisma.property.count(),
  prisma.housingRequest.count(),
  prisma.order.count(),
]);
console.log('COUNTS', JSON.stringify({students,drivers,owners,restaurants,offers,trips,bookings,props,housing,ordersN}));
const pending = await prisma.verificationRequest.findMany({ where: { status: 'PENDING_REVIEW' }, include: { user: { select: { fullName: true, role: true, phone: true, email: true, createdAt: true } }, documents: true } });
console.log('PENDING', JSON.stringify(pending.map(p=>({ id:p.id, role:p.role, status:p.status, createdAt:p.createdAt.toISOString(), user:p.user.fullName, phone:p.user.phone, docs:p.documents.map(d=>({type:d.type,status:d.status,fileName:d.fileName})) })), null, 0));
const byStatus = await prisma.verificationRequest.groupBy({ by: ['status'], _count: { _all: true } });
console.log('VERIF BY STATUS', JSON.stringify(byStatus));
const offersAll = await prisma.offer.findMany({ select: { title: true, status: true, price: true, quantityAvailable: true, pickupEnabled: true, deliveryEnabled: true, description: true } });
console.log('OFFERS', JSON.stringify(offersAll));
await prisma.$disconnect();
})().catch(e=>{console.error(e);process.exit(1)});
