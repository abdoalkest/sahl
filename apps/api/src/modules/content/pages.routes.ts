import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The pages a visitor reads without signing in: about, terms, privacy, the
 * refund rules. They live in the database so an admin can change them, and the
 * web app keeps a written default for any page nobody has touched, so a page is
 * never blank.
 */
export const PAGES = [
  'about',
  'services',
  'faq',
  'contact',
  'terms',
  'privacy',
  'refunds',
  'transport-policy',
  'payment-policy',
] as const;
export type PageKey = (typeof PAGES)[number];

const pageKey = z.enum(PAGES);
/* The admin side may write a key that is not public yet: a page being drafted,
   or a test writing to a scratch row it removes afterwards. The public read
   still serves only the keys in PAGES. */
const anyKey = z.string().trim().regex(/^[a-z0-9-]{2,40}$/);

const pageInput = z
  .object({
    titleAr: z.string().trim().min(2).max(120),
    titleEn: z.string().trim().min(2).max(120),
    bodyAr: z.string().trim().min(20).max(8000),
    bodyEn: z.string().trim().min(20).max(8000),
  })
  .strict();

const TABLE = 'platform_pages';

/* Names go through Prisma.raw, values through Prisma.sql — nothing in this file
   is assembled by string concatenation (review, 22 Dec 2026). */
const ENSURE_SQL = Prisma.sql`
  CREATE TABLE IF NOT EXISTS ${Prisma.raw(TABLE)} (
    key        text        PRIMARY KEY,
    title_ar   text        NOT NULL,
    title_en   text        NOT NULL,
    body_ar    text        NOT NULL,
    body_en    text        NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by text
  )
`;

/* The written page for a key nobody has edited yet. A visitor who asks for
   /public/pages/faq gets the page, not a 404 with the text living only in the
   browser bundle: the row is written on the first read and the admin can then
   change it like any other page. */
const DEFAULTS: Record<PageKey, { titleAr: string; titleEn: string; bodyAr: string; bodyEn: string }> = {
  about: {
    titleAr: 'من نحن',
    titleEn: 'About SAHL',
    bodyAr: 'سهل بيجمع خدمات الحياة الجامعية في مكان واحد، وبيبدأ في طنطا مع طلاب جامعة طنطا.\n\nالمشكلة: الطالب بيدوّر بين جروبات وصفحات عشان يلاقي سكن أو توصيلة أو مكان يذاكر فيه، ومش دايمًا بيقدر يتأكد من البيانات.\n\nهدفنا: نخلّي البحث والاختيار أسهل ببيانات حقيقية، وكل مقدم خدمة على المنصة بيمر على مراجعة مستندات قبل ما ينشر.',
    bodyEn: 'SAHL brings student services together in one place, starting in Tanta with Tanta University students.\n\nThe problem: a student hunts through groups and pages to find a flat, a ride or a place to study, and cannot always tell what is real.\n\nOur aim: make searching and choosing easier with real data, and every provider passes a document review before publishing.',
  },
  services: {
    titleAr: 'الخدمات',
    titleEn: 'Services',
    bodyAr: 'السكن: شقق وأوض للطلبة، من ملاك تم مراجعة مستنداتهم.\n\nالمواصلات: مقاعد في رحلات بين طنطا والجامعة، مع سائقين موثّقين وعربية متحققة.\n\nالأكل والعروض: عروض من مطاعم وكافيهات موثّقة، بأسعار مكتوبة ووقت تحضير معروف.\n\nأماكن المذاكرة: أماكن هادية فيها واي فاي وكهربا، بأسعار تبدأ من رقم واضح.\n\nالكافيهات: كود خصم للطلبة من الكافيه، والكافيه بياخد حصته من المنصة.',
    bodyEn: 'Housing: flats and rooms for students, from owners whose documents were reviewed.\n\nTransport: seats on rides between Tanta and the university, with verified drivers and checked cars.\n\nFood and offers: offers from verified kitchens and cafes, with a written price and a known preparation time.\n\nStudy spots: quiet places with wifi and power, with a starting price.\n\nCafes: a student code from the cafe, and the cafe settles its share with the platform.',
  },
  faq: {
    titleAr: 'أسئلة متكررة',
    titleEn: 'Questions',
    bodyAr: 'إزاي أتأكد إن صاحب الشقة حقيقي؟ كل صاحب سكن بيرفع مستندات، والإدارة بتراجعها قبل ما وحداته تظهر للطلبة.\n\nأقدر أحجز مقعد في رحلة؟ أيوة، تختار الرحلة والمقاعد، والسائق بيوافق، والدفع بيتسجل على المنصة.\n\nلو الأوردر اتأخر؟ تقدر تفتح شكوى من حسابك، والشكوى بتوصل للإدارة بوقتها.\n\nبقى عندي كود الطالب إزاي؟ اطلبه من صفحة الكافيه، والكود بيظهر للكافيه على الكاشير.',
    bodyEn: 'How do I know a landlord is real? Every landlord uploads documents and the desk reviews them before any unit is shown to students.\n\nCan I book a seat on a ride? Yes. Pick the ride and the seats, the driver accepts, and the payment is recorded on the platform.\n\nWhat if an order is late? Open a complaint from your account; it reaches the desk with its time.\n\nHow do I get the student code? Ask for it on the cafe page, and the code is shown to the cafe at the counter.',
  },
  contact: {
    titleAr: 'كلمنا',
    titleEn: 'Contact',
    bodyAr: 'لو عندك سؤال أو مشكلة، ابعت من صفحة «كلمنا» في الموقع، والرسالة بتوصل للإدارة بوقتها وباسمك.\n\nلو أنت مقدم خدمة وعايز تنشر على المنصة، ابعت طلب توثيق من حسابك، وبعد المراجعة يفتح النشر.\n\nمفيش رسايل SMS في النسخة الحالية، فالتوثيق بيتم من الإدارة بضغطة، وكل ضغطة بتتسجل في سجل العمليات.',
    bodyEn: 'If you have a question or a problem, send it from the contact page; the message reaches the desk with its time and your name.\n\nIf you are a provider and want to publish here, send a verification request from your account; publishing opens after the review.\n\nThere are no SMS messages in this version, so the desk confirms by hand and every press is written to the audit log.',
  },
  terms: {
    titleAr: 'الشروط',
    titleEn: 'Terms',
    bodyAr: 'باستخدامك المنصة بتوافق على إن البيانات اللي بتكتبها صح، وإن الحساب مسؤوليتك. المنصة بتوصل الطالب بمقدم الخدمة، والتعامل المالي بيتم بالطريقة المكتوبة في كل خدمة.\n\nفريق الدعم ممكن يدخل حسابك للمساعدة في مشكلة بلّغت عنها، بجلسة منفصلة مسجّلة في سجل التدقيق بسبب مكتوب، وممنوع فيها الصرف أو الاسترداد أو الحذف أو تغيير كلمة السر وبيانات الدخول، ومش بنخزّن أي باسورد. هتلاقي إشعار على حسابك كل مرة يحصل ده.',
    bodyEn: 'By using the platform you agree that the details you enter are correct and that the account is your responsibility. The platform connects the student with the provider, and money moves the way each service states.\n\nSupport may open your account to help with a problem you reported: a separate session, written to the audit log with a reason, in which spending, refunds, deletion and any change to your password or sign-in details are refused. No password is ever stored. You get a notice on your account every time it happens.',
  },
  privacy: { titleAr: 'الخصوصية', titleEn: 'Privacy', bodyAr: 'بنحتفظ بالبيانات اللي محتاجينها لتشغيل الخدمة: الاسم، الموبايل، والإيميل. رقم الموبايل بيظهر لمقدم الخدمة بس لما تكون طلبت منه حاجة. مفيش بيانات بتتباع لأي طرف تاني.', bodyEn: 'We keep what the service needs: name, mobile and email. Your mobile is shown to a provider only when you asked them for something. No data is sold to anyone.' },
  refunds: { titleAr: 'الاسترجاع', titleEn: 'Refunds', bodyAr: 'لو الطلب اتلغى قبل ما المطعم يبدأ التحضير، المبلغ بيرجع كامل. بعد ما التحضير يبدأ، بيتخصم اللي اتحضر. طلب استرجاع بيتفتح من صفحة الطلب ومحدش بياخد قرار من غير ما يتسجل.', bodyEn: 'If an order is cancelled before the kitchen starts, the amount comes back in full. Once preparation starts, what was made is deducted. A refund is opened from the order page and no decision is taken without a record.' },
  'transport-policy': { titleAr: 'سياسة الرحلات', titleEn: 'Rides policy', bodyAr: 'السائق لازم يكون موثّق وعربيته متحققة قبل نشر أي رحلة. المقعد بيتحجز بعد موافقة السائق، ولو السائق لغى الرحلة، الحجز والدفع بيتقفلوا معاها.', bodyEn: 'A driver must be verified and his car checked before publishing a ride. A seat is booked once the driver accepts, and if the driver cancels, the booking and its payment close with it.' },
  'payment-policy': { titleAr: 'سياسة الدفع', titleEn: 'Payment policy', bodyAr: 'كل مبلغ بيتسجل على المنصة بمرجعه وحالته، والدفع كاش عند الاستلام أو التسليم في النسخة الحالية. مفيش مبلغ بيتحسب من غير ما يبقى له صف بحالته.', bodyEn: 'Every amount is recorded on the platform with its reference and its state. Payment is cash on pickup or delivery in this version, and no amount is counted without a row that carries its state.' },
};

type PrismaClientType = NonNullable<ReturnType<typeof getPrisma>>;
let ensured = false;

async function ensure(prisma: PrismaClientType): Promise<void> {
  if (ensured) return;
  await prisma.$executeRaw(ENSURE_SQL);
  /* Every page the router accepts has a written row from the first read, so no
     page answers 404 while its text sits only in the browser bundle. */
  for (const key of PAGES) {
    const page = DEFAULTS[key];
    await prisma.$executeRaw(
      Prisma.sql`INSERT INTO ${Prisma.raw(TABLE)} (key, title_ar, title_en, body_ar, body_en)
        VALUES (${key}, ${page.titleAr}, ${page.titleEn}, ${page.bodyAr}, ${page.bodyEn}) ON CONFLICT (key) DO NOTHING`,
    );
  }
  ensured = true;
}

type Row = {
  key: string;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  updated_at: Date;
};

const shape = (row: Row) => {
  const fallback = DEFAULTS[row.key as PageKey];
  return {
    key: row.key,
    titleAr: row.title_ar,
    titleEn: row.title_en,
    bodyAr: row.body_ar,
    bodyEn: row.body_en,
    /* A row that still says exactly what the seed put there is a placeholder,
       not an edit: the page keeps the written default instead of showing it. */
    seeded: Boolean(fallback && fallback.bodyAr === row.body_ar),
    updatedAt: row.updated_at.toISOString(),
  };
};

export const publicPagesRouter = Router();

publicPagesRouter.get(
  '/pages/:key',
  asyncHandler(async (req, res) => {
    const key = pageKey.safeParse(String(req.params.key));
    if (!key.success) throw HttpError.notFound('That page does not exist.');
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await ensure(prisma);
    let rows = await prisma.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM ${Prisma.raw(TABLE)} WHERE key = ${key.data}`);
    /* A page whose row is gone is written again from its default, so a reader
       always gets the words and never a blank page with a 200. */
    if (rows.length === 0) {
      const page = DEFAULTS[key.data];
      await prisma.$executeRaw(
        Prisma.sql`INSERT INTO ${Prisma.raw(TABLE)} (key, title_ar, title_en, body_ar, body_en)
          VALUES (${key.data}, ${page.titleAr}, ${page.titleEn}, ${page.bodyAr}, ${page.bodyEn}) ON CONFLICT (key) DO NOTHING`,
      );
      rows = await prisma.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM ${Prisma.raw(TABLE)} WHERE key = ${key.data}`);
    }
    const row = rows[0];
    res.setHeader('cache-control', 'no-store');
    sendData(res, { page: row ? shape(row) : null });
  }),
);

export const adminPagesRouter = Router();
adminPagesRouter.use(requireAuth, requireRole('ADMIN'));

adminPagesRouter.get(
  '/pages',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await ensure(prisma);
    const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`SELECT * FROM ${Prisma.raw(TABLE)} ORDER BY key`);
    sendData(res, { pages: rows.map(shape) });
  }),
);

adminPagesRouter.put(
  '/pages/:key',
  asyncHandler(async (req, res) => {
    const key = anyKey.safeParse(String(req.params.key));
    if (!key.success) throw HttpError.notFound('That page does not exist.');
    const parsed = pageInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await ensure(prisma);
    const rows = await prisma.$queryRaw<Row[]>(
      Prisma.sql`INSERT INTO ${Prisma.raw(TABLE)} (key, title_ar, title_en, body_ar, body_en, updated_at, updated_by)
       VALUES (${key.data}, ${parsed.data.titleAr}, ${parsed.data.titleEn}, ${parsed.data.bodyAr}, ${parsed.data.bodyEn}, now(), ${req.auth!.userId})
       ON CONFLICT (key) DO UPDATE
         SET title_ar = EXCLUDED.title_ar, title_en = EXCLUDED.title_en,
             body_ar = EXCLUDED.body_ar, body_en = EXCLUDED.body_en,
             updated_at = now(), updated_by = EXCLUDED.updated_by
       RETURNING *`,
    );
    await prisma.auditLog
      .create({
        data: {
          actorId: req.auth!.userId,
          action: 'PLATFORM_PAGE_UPDATED',
          entityType: 'PLATFORM_PAGE',
          entityId: key.data,
          after: { key: key.data, titleAr: parsed.data.titleAr, titleEn: parsed.data.titleEn },
        },
      })
      .catch(() => undefined);
    sendData(res, { page: shape(rows[0] as Row) });
  }),
);
