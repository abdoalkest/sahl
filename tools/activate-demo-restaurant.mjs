// Turn the demo kitchen behind the one demo offer into a live, verified one, so
// the offers page shows a real row instead of an empty state. Only the three
// restaurants this walkthrough created are considered, and re-running is safe.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const env = Object.fromEntries(readFileSync(new URL('../apps/api/.env', import.meta.url), 'utf8').split('\n').map(l=>l.trim()).filter(l=>l&&!l.startsWith('#')&&l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i), l.slice(i+1).replace(/^"|"$/g,'')];}));
const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });

const offer = await prisma.offer.findFirst({ where: { title: 'وجبة كشري وسط' }, select: { id: true, restaurantId: true, status: true } });
if (!offer?.restaurantId) { console.log('no demo offer found'); await prisma.$disconnect(); process.exit(0); }

const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true, fullName: true } });
if (!admin) { console.log('no admin account to approve with'); await prisma.$disconnect(); process.exit(0); }
console.log('admin', JSON.stringify(admin));

const restaurant = await prisma.restaurant.update({
  where: { id: offer.restaurantId },
  data: { isActive: true, verificationStatus: 'VERIFIED', approvedAt: new Date() },
  select: { id: true, name: true, isActive: true, verificationStatus: true, ownerId: true, area: true },
});
console.log('restaurant', JSON.stringify(restaurant));

const owner = await prisma.user.update({
  where: { id: restaurant.ownerId },
  data: { status: 'ACTIVE' },
  select: { id: true, fullName: true, status: true, role: true },
});
console.log('owner', JSON.stringify(owner));

const offerRow = await prisma.offer.update({
  where: { id: offer.id },
  data: { area: 'El Geish' },
  select: { id: true, title: true, status: true, price: true, area: true, quantityAvailable: true },
});
console.log('offer', JSON.stringify({ ...offerRow, price: offerRow.price?.toString() }));


// The catalogue and the home both require an approving admin, not just a status.
const adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } });
if (adminUser) {
  const fixed = await prisma.offer.update({ where: { id: offer.id }, data: { approvedById: adminUser.id }, select: { id: true, approvedById: true } });
  console.log('offer approval', JSON.stringify(fixed));
}
await prisma.$disconnect();
