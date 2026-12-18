import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const env = Object.fromEntries(readFileSync(new URL('../apps/api/.env', import.meta.url), 'utf8').split('\n').map(l=>l.trim()).filter(l=>l&&!l.startsWith('#')&&l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i), l.slice(i+1).replace(/^"|"$/g,'')];}));
const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
const o = await prisma.offer.findFirst({ where: { title: 'وجبة كشري وسط' }, include: { restaurant: { select: { name: true, isActive: true, verificationStatus: true, owner: { select: { status: true, deletedAt: true } } } } } });
console.log(JSON.stringify({ id: o?.id, status: o?.status, approvedAt: o?.approvedAt, approvedById: o?.approvedById, startsAt: o?.startsAt, endsAt: o?.endsAt, kind: o?.kind, quantity: o?.quantityAvailable, restaurant: o?.restaurant }, null, 0));
await prisma.$disconnect();
