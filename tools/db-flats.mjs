// The three walkthrough flats were seeded with one title, so /housing and the
// search results read as three copies. This gives each one its own name, rent,
// size and photograph. Only the rows this walkthrough created are touched.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const env = Object.fromEntries(
  readFileSync(new URL('../apps/api/.env', import.meta.url), 'utf8')
    .split('\n').map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]; }),
);
const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });

const ROWS = [
  {
    match: 'شقة بغرفتين قريبة من الجامعة',
    data: {
      title: 'شقة بغرفتين على شارع الجيش',
      description: 'شقة بغرفتين وحمام ومطبخ، الدور التاني، على بعد عشر دقايق مشي من بوابة الجامعة. التكييف مش موجود بس فيه مراوح سقف، والميه والكهربا على العداد.',
      monthlyRent: '4000.00', rooms: 2, bathrooms: 1, areaSqm: '85.00', area: 'El Geish', furnishing: 'FURNISHED',
      amenities: ['wifi', 'elevator', 'balcony'],
    },
    image: { url: '/img/home/room-calm.jpg', alt: 'أوضة نوم فاضية بنور النهار على أرض خشب' },
  },
  {
    match: 'شقة بغرفتين قريبة من الجامعة',
    data: {
      title: 'سكن طلبة بغرفة مشتركة في سيدي عبد الرحمن',
      description: 'غرفة في شقة مشتركة مع طالبين تانيين، كل واحد سريره ودولابه. المطبخ والصالة مشتركين، والواي فاي متوصّل. الإيجار للسرير في الشهر.',
      monthlyRent: '1800.00', rooms: 1, bathrooms: 1, areaSqm: '22.00', area: 'Sidi Abdel Rahman', furnishing: 'FURNISHED',
      amenities: ['wifi', 'shared_kitchen'],
    },
    image: { url: '/img/home/arch-calm.jpg', alt: 'شقة فاضية بشبابيك كبيرة ونور طبيعي' },
  },
  {
    match: 'شقة بغرفتين قريبة من الجامعة',
    data: {
      title: 'شقة تلات غرف للعيلة أو مجموعة طلبة',
      description: 'شقة واسعة بتلات غرف في شارع البحر، مناسبة لأربعة طلبة. فيها مطبخ كبير وبلكونة وشباك على الشارع، والدور الخامس فيه أسانسير.',
      monthlyRent: '5600.00', rooms: 3, bathrooms: 2, areaSqm: '120.00', area: 'El Bahr', furnishing: 'SEMI_FURNISHED',
      amenities: ['elevator', 'balcony', 'wifi'],
    },
    image: { url: '/img/home/desk-calm.jpg', alt: 'مكتب خشب جنب شباك بنور طبيعي' },
  },
];

for (const row of ROWS) {
  const property = await prisma.property.findFirst({
    where: { title: { contains: row.match }, NOT: { title: { contains: 'الجيش' } }, NOT: { title: { contains: 'سيدي' } }, NOT: { title: { contains: 'تلات' } } },
    orderBy: { id: 'asc' },
    select: { id: true, title: true },
  });
  if (!property) { console.log('skip', row.data.title, '(no free row)'); continue; }
  await prisma.property.update({ where: { id: property.id }, data: row.data });
  await prisma.propertyImage.deleteMany({ where: { propertyId: property.id } });
  await prisma.propertyImage.create({ data: { propertyId: property.id, position: 0, ...row.image } });
  console.log('updated', property.id, '->', row.data.title, row.data.monthlyRent);
}

const left = await prisma.property.findMany({ where: { title: { contains: 'شقة بغرفتين قريبة من الجامعة' } }, select: { id: true, title: true } });
console.log('remaining generic', left.length);
await prisma.$disconnect();
