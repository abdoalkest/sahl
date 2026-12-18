import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const env = Object.fromEntries(readFileSync(new URL('../apps/api/.env', import.meta.url),'utf8').split('\n').map(l=>l.trim()).filter(l=>l&&!l.startsWith('#')&&l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).replace(/^"|"$/g,'')];}));
const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });

const generic = await prisma.property.findFirst({ where: { title: 'شقة بغرفتين قريبة من الجامعة' }, select: { id: true, status: true } });
if (generic) {
  await prisma.property.update({
    where: { id: generic.id },
    data: {
      title: 'شقة بغرفتين قريبة من كلية الطب',
      description: 'شقة بغرفتين في هدوء قريب من كلية الطب، الدور الأول، فيها مطبخ مجهّز وحمام واسع. مناسبة لطالبين بيحبوا الهدوء.',
      monthlyRent: '4200.00', rooms: 2, bathrooms: 1, areaSqm: '90.00', area: 'El Geish', furnishing: 'FURNISHED',
      amenities: ['wifi', 'quiet_street'],
    },
  });
  await prisma.propertyImage.deleteMany({ where: { propertyId: generic.id } });
  await prisma.propertyImage.create({ data: { propertyId: generic.id, position: 0, url: '/img/home/room-calm.jpg', alt: 'أوضة نوم فاضية بنور النهار' } });
  console.log('renamed', generic.id, generic.status);
}
const draft = await prisma.property.findFirst({ where: { title: 'شقة بغرفتين على شارع الجيش', status: 'DRAFT' }, select: { id: true } });
if (draft) { await prisma.property.update({ where: { id: draft.id }, data: { title: 'شقة بغرفتين على شارع البحر (مسودة)' } }); console.log('draft renamed', draft.id); }
const rows = await prisma.property.findMany({ select: { status: true, monthlyRent: true, rooms: true, area: true, title: true }, orderBy: { status: 'asc' } });
for (const r of rows) console.log(r.status, r.monthlyRent.toString(), r.rooms, r.area, '|', r.title);
await prisma.$disconnect();
