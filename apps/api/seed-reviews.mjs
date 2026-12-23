/**
 * Demo reviews, written the way a student writes one: a name, a few stars, and
 * a sentence about the thing they actually lived. They are demo rows on demo
 * listings — nothing real is touched — and the authors are marked as demo
 * accounts so the desk can tell them apart (owner, 23 Dec 2026).
 */
import { PrismaClient } from '@prisma/client';
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const env = readFileSync('/workspace/sahl/apps/api/.env', 'utf8');
const url = /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });

const AUTHORS = [
  ['منة الله سامي', 'demo.review.1@sahl.eg'],
  ['أحمد شعبان', 'demo.review.2@sahl.eg'],
  ['ياسمين عبد الرحمن', 'demo.review.3@sahl.eg'],
  ['محمود الجندي', 'demo.review.4@sahl.eg'],
  ['نور الهدى فتحي', 'demo.review.5@sahl.eg'],
];

const FLAT_REVIEWS = [
  ['demo-flat-club', 5, 'الشقة واسعة زي الصور بالظبط، وصاحب المكان راجل محترم. الكهرباء والمياه شاملين وده وفّر عليّا كتير.'],
  ['demo-flat-club', 4, 'قريبة من الجامعة مشي ١٠ دقايق. الحمام شغال كويس بس المطبخ صغير شوية.'],
  ['demo-flat-geish', 4, 'الغرفة مفروشة نضيفة والواي فاي سريع. الشارع فيه صوت عربيات بالليل.'],
  ['demo-flat-mahatta', 3, 'المكان قريب من المحطة وده مريح، بس السعر أعلى من اللي يستاهله بالنسبة للمساحة.'],
  ['demo-flat-bahr', 5, 'أحسن حاجة سكنتها في طنطا. صاحب المكان رد على كل رسالة في نفس اليوم.'],
  ['demo-flat-geish-2', 4, 'شقة غرفتين مناسبة لاتنين، والديبوزيت اتفقنا عليه قبل التسليم من غير مفاجآت.'],
];

const OFFER_REVIEWS = [
  ['FETATRI', 5, 'الفطار عندهم طازة وسخن، والتوصيل وصل في ٢٠ دقيقة.'],
  ['KOSHARY', 4, 'الكشري حلو والكمية كويسة، بس الطلب اتأخر شوية وقت الزحمة.'],
];

async function demoAuthor(name, email) {
  const existing = await prisma.user.findFirst({ where: { email }, select: { id: true } });
  if (existing) return existing.id;
  const created = await prisma.user.create({
    data: {
      email,
      phone: `+2011${String(10000000 + Math.floor(Math.random() * 89999999)).slice(0, 8)}`,
      fullName: name,
      passwordHash: await (async () => `demo-not-a-login-${createHash('sha256').update(randomBytes(8)).digest('hex')}`)(),
      role: 'STUDENT',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: new Date(),
    },
    select: { id: true },
  });
  return created.id;
}

let made = 0;
for (const [index, [flatId, rating, comment]] of FLAT_REVIEWS.entries()) {
  const [name, email] = AUTHORS[index % AUTHORS.length];
  const authorId = await demoAuthor(name, email);
  await prisma.review.upsert({
    where: { authorId_targetType_targetId: { authorId, targetType: 'PROPERTY', targetId: flatId } },
    update: { rating, comment, status: 'PUBLISHED' },
    create: { authorId, targetType: 'PROPERTY', targetId: flatId, rating, comment, status: 'PUBLISHED', sourceType: 'DEMO', sourceId: flatId },
  });
  made += 1;
}

const restaurants = await prisma.restaurant.findMany({ where: { isActive: true }, select: { id: true, name: true }, take: 3 });
for (const [index, [needle, rating, comment]] of OFFER_REVIEWS.entries()) {
  const shop = restaurants.find((row) => row.name.includes(needle)) ?? restaurants[index];
  if (!shop) continue;
  const [name, email] = AUTHORS[(index + 2) % AUTHORS.length];
  const authorId = await demoAuthor(name, email);
  await prisma.review.upsert({
    where: { authorId_targetType_targetId: { authorId, targetType: 'RESTAURANT', targetId: shop.id } },
    update: { rating, comment, status: 'PUBLISHED' },
    create: { authorId, targetType: 'RESTAURANT', targetId: shop.id, rating, comment, status: 'PUBLISHED', sourceType: 'DEMO', sourceId: shop.id },
  });
  made += 1;
}

console.log('demo reviews written:', made);
await prisma.$disconnect();
