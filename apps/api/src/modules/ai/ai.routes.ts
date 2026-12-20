import { sensitiveLimit } from '../../lib/rate-limit.js';
import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { attachAuth } from '../../middleware/auth.js';
import { loadCatalog } from '../public/catalog.js';

/**
 * SAHL assistant.
 *
 * There is no external model key in this build, so the assistant answers by
 * reading the platform's own catalogue and never invents a listing: every
 * sentence it returns is built from rows it found, and the ids of those rows
 * travel with the answer as citations (spec 12.10). When it finds nothing it
 * says so and points at the page that would hold it.
 */
export const aiRouter: Router = Router();

const askInput = z.object({
  message: z.string().trim().min(2).max(600),
  locale: z.enum(['ar', 'en']).default('ar'),
  conversationId: z.string().trim().min(8).max(40).optional(),
  surface: z.enum(['PUBLIC_PAGE', 'FLOATING_BUTTON', 'STUDENT_DASHBOARD']).default('PUBLIC_PAGE'),
});

type Service = 'housing' | 'offers' | 'transport' | 'study-spots';

const SERVICE_WORDS: Array<{ service: Service; words: string[]; path: string }> = [
  { service: 'housing', words: ['سكن', 'شقة', 'شققة', 'غرفة', 'إيجار', 'ايجار', 'سكن طلبة', 'housing', 'flat', 'apartment', 'room', 'rent'], path: '/housing' },
  { service: 'offers', words: ['أكل', 'اكل', 'مطعم', 'كافيه', 'كافي', 'عرض', 'عروض', 'كشري', 'food', 'restaurant', 'cafe', 'offer', 'meal'], path: '/offers' },
  { service: 'transport', words: ['رحلة', 'رحلات', 'مشوار', 'توصيل', 'مواصلات', 'سواق', 'ride', 'rides', 'trip', 'transport'], path: '/transport' },
  { service: 'study-spots', words: ['مذاكرة', 'أذاكر', 'اذاكر', 'قاعة', 'study', 'library'], path: '/study-spots' },
];

function pickService(text: string): { service: Service; path: string } | null {
  const lower = text.toLowerCase();
  for (const entry of SERVICE_WORDS) {
    if (entry.words.some((word) => lower.includes(word.toLowerCase()))) {
      return { service: entry.service, path: entry.path };
    }
  }
  return null;
}

const HOW_TO: { booking: { ar: string; en: string }; verify: { ar: string; en: string }; payment: { ar: string; en: string } } = {
  booking: {
    ar: 'الحجز محتاج حساب مؤكد بالبريد والموبايل. من صفحة الخدمة اختار اللي يناسبك، وابعت الطلب؛ المكان بيرد عليك، وكل حاجة بتظهر في لوحة حسابك.',
    en: 'Booking needs a confirmed email and mobile. Open the service, pick what fits, and send the request; the provider answers, and everything shows in your dashboard.',
  },
  verify: {
    ar: 'التوثيق من صفحة «توثيق الحساب»: بتأكد البريد والموبايل بكود، وأصحاب الخدمات بيرفعوا مستنداتهم وبعد موافقة الإدارة يقدروا ينشروا.',
    en: 'Verification lives on the verification page: confirm email and mobile with a code; providers upload documents and can publish once an admin approves.',
  },
  payment: {
    ar: 'الدفع في النسخة دي كاش عند التسليم أو الاستلام، وبيتسجل باسم العملية. مفيش دفع إلكتروني متاح لسه.',
    en: 'Payment in this build is cash on handover, recorded against the order. No online payment is available yet.',
  },
};

aiRouter.post(
  '/ai/ask',
  attachAuth,
  sensitiveLimit({ windowMs: 60_000, limit: 20, name: 'ai-ask' }),
  asyncHandler(async (req, res) => {
    const input = askInput.safeParse(req.body);
    if (!input.success) throw HttpError.validation(input.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const started = Date.now();
    const { message, locale } = input.data;
    const ar = locale === 'ar';

    /* A signed-out visitor has no account, so a null userId would match every
       other visitor's conversation. Their thread is only the one they hold the
       id of, and only when it has no owner. */
    const conversation = input.data.conversationId
      ? await prisma.aiConversation.findFirst({
          where: req.auth?.userId
            ? { id: input.data.conversationId, userId: req.auth.userId }
            : { id: input.data.conversationId, userId: null },
        })
      : null;
    const thread =
      conversation ??
      (await prisma.aiConversation.create({
        data: {
          userId: req.auth?.userId ?? null,
          surface: input.data.surface,
          locale: ar ? 'AR' : 'EN',
          title: message.slice(0, 60),
        },
      }));

    await prisma.aiMessage.create({ data: { conversationId: thread.id, role: 'USER', content: message } });

    const service = pickService(message);
    const citations: string[] = [];
    let answer: string;
    let items: Array<{ id: string; title: string; price: string | null; area: string | null }> = [];
    let path: string | null = null;

    if (service) {
      const result = await loadCatalog(prisma, service.service, { page: 1, locale } as never);
      const rows = (result.items ?? []).slice(0, 3);
      path = service.path;
      citations.push(...rows.map((row) => row.id));
      items = rows.map((row) => ({ id: row.id, title: row.title, price: row.price ?? null, area: row.area ?? null }));
      if (rows.length) {
        answer = ar
          ? `لقيت ${rows.length} ${rows.length === 1 ? 'نتيجة' : 'نتايج'} في ${labelOf(service.service, true)}. الأسماء والأسعار اللي تحت من الجداول مباشرة، والتفاصيل في صفحة الخدمة.`
          : `I found ${rows.length} ${rows.length === 1 ? 'result' : 'results'} in ${labelOf(service.service, false)}. The names and prices below come straight from the tables; details are on the service page.`;
      } else {
        answer = ar
          ? `مفيش ${labelOf(service.service, true)} منشور دلوقتي. مش هخترع لك حاجة؛ الصفحة هتفضل فاضية لحد ما حد ينشر.`
          : `There is nothing published in ${labelOf(service.service, false)} right now. I will not invent one; the page stays empty until someone publishes.`;
      }
    } else if (/حجز|احجز|book/i.test(message)) {
      answer = ar ? HOW_TO.booking.ar : HOW_TO.booking.en;
      path = '/services';
    } else if (/توثيق|وثّق|verify/i.test(message)) {
      answer = ar ? HOW_TO.verify.ar : HOW_TO.verify.en;
      path = '/verify';
    } else if (/دفع|فلوس|payment|pay/i.test(message)) {
      answer = ar ? HOW_TO.payment.ar : HOW_TO.payment.en;
      path = '/payment-policy';
    } else {
      answer = ar
        ? 'أقدر أدور لك في السكن، والعروض، والرحلات، وأماكن المذاكرة، وأقول لك إزاي تحجز أو توثّق حسابك. اكتب مثلاً: «عايز شقة قريبة من الجامعة».'
        : 'I can search housing, offers, rides and study spots, and explain booking or verification. Try: "a flat near the university".';
      path = '/services';
    }

    const reply = await prisma.aiMessage.create({
      data: {
        conversationId: thread.id,
        role: 'ASSISTANT',
        content: answer,
        citations: citations.length ? citations : undefined,
      },
    });
    await prisma.aiUsageLog.create({
      data: {
        userId: req.auth?.userId ?? null,
        conversationId: thread.id,
        feature: 'sahl_assistant',
        model: 'catalogue-rules',
        inputTokens: Math.ceil(message.length / 4),
        outputTokens: Math.ceil(answer.length / 4),
        latencyMs: Date.now() - started,
      },
    });

    sendData(res, {
      conversationId: thread.id,
      answer,
      messageId: reply.id,
      path,
      citations,
      items,
    });
  }),
);

aiRouter.get(
  '/ai/history',
  attachAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    if (!req.auth) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to see your conversation.');
    const rows = await prisma.aiConversation.findMany({
      where: { userId: req.auth.userId },
      orderBy: { updatedAt: 'desc' },
      take: 5,
      include: { messages: { orderBy: { createdAt: 'asc' }, take: 40 } },
    });
    sendData(res, {
      conversations: rows.map((row) => ({
        id: row.id,
        title: row.title,
        messages: row.messages.map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt })),
      })),
    });
  }),
);

function labelOf(service: Service, ar: boolean): string {
  const labels: Record<Service, [string, string]> = {
    housing: ['السكن', 'housing'],
    offers: ['العروض', 'offers'],
    transport: ['الرحلات', 'rides'],
    'study-spots': ['أماكن المذاكرة', 'study spots'],
  };
  return labels[service][ar ? 0 : 1];
}
