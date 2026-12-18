// The demo kitchen opens four tables so the booking flow has real capacity.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const env = Object.fromEntries(readFileSync(new URL('../apps/api/.env', import.meta.url),'utf8').split('\n').map(l=>l.trim()).filter(l=>l&&!l.startsWith('#')&&l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).replace(/^"|"$/g,'')];}));
const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
const restaurant = await prisma.restaurant.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
if (!restaurant) { console.log('no active restaurant'); process.exit(0); }
const TABLES = [
  { label: 'T1', seats: 2 }, { label: 'T2', seats: 2 }, { label: 'T3', seats: 4 }, { label: 'T4', seats: 6 },
];
for (const table of TABLES) {
  await prisma.restaurantTable.upsert({
    where: { restaurantId_label: { restaurantId: restaurant.id, label: table.label } },
    update: { seats: table.seats, isActive: true },
    create: { restaurantId: restaurant.id, ...table },
  });
}
console.log('tables for', restaurant.name, await prisma.restaurantTable.count({ where: { restaurantId: restaurant.id } }));
await prisma.$disconnect();
