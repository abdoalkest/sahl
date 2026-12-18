import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
(async () => {
const url = /^DATABASE_URL=(.*)$/m.exec(readFileSync('apps/api/.env','utf8'))![1]!.trim().replace(/^"|"$/g,'');
const prisma = new PrismaClient({ datasources: { db: { url } } });
const dp = await prisma.driverProfile.findMany({ include: { user: { select: { fullName: true } }, vehicles: true } });
for (const p of dp) console.log('DP', p.user.fullName, p.id, JSON.stringify(p.vehicles.map(v=>({make:v.make,model:v.model,plate:v.plateNumber,seats:v.seats,status:v.status}))), 'licence:', p.licenseNumber ?? '-');
const op = await prisma.propertyOwnerProfile.findMany({ include: { user: { select: { fullName: true } } } });
for (const p of op) console.log('OP', p.user.fullName, p.id, p.companyName ?? '-');
const rest = await prisma.restaurant.findMany({ include: { owner: { select: { fullName: true } } } });
for (const r of rest) console.log('REST', r.name, r.owner.fullName, r.id, r.isActive, r.verificationStatus);
await prisma.$disconnect();
})().catch(e=>{console.error(e);process.exit(1)});
