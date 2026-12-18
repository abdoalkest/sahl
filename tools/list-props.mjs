import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(new URL('/workspace/sahl/apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const env = Object.fromEntries(readFileSync('/workspace/sahl/apps/api/.env','utf8').split('\n').map(l=>l.trim()).filter(l=>l&&!l.startsWith('#')&&l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).replace(/^"|"$/g,'')];}));
const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
const rows = await prisma.property.findMany({ select: { id: true, title: true, status: true, monthlyRent: true, area: true, rooms: true } });
for (const r of rows) console.log(r.status, r.monthlyRent.toString(), r.rooms, r.area, '|', r.title);
await prisma.$disconnect();
