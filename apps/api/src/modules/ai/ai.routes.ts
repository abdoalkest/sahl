import { sensitiveLimit } from '../../lib/rate-limit.js';
import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { attachAuth } from '../../middleware/auth.js';
import { loadCatalog } from '../public/catalog.js';
import { env } from '../../env.js';
import { logger } from '../../lib/logger.js';
import { providerFromEnv } from './providers.js';
import { askAgent } from './agent.js';
import { answerFromCatalogue, answerPersonal, cacheGet, cacheKey, cacheSet, cardsByIds, cardsFor, langOf, parsePriceRange, pickService as pickServiceFast } from './fast.js';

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

/** Why the model did not answer: a quota, a key, a timeout, or the model itself. */
function failureReason(error: unknown): 'quota' | 'auth' | 'timeout' | 'model' {
  const message = (error instanceof Error ? `${error.name} ${error.message}` : String(error)).toLowerCase();
  if (message.includes('429') || message.includes('quota') || message.includes('rate limit')) return 'quota';
  if (message.includes('401') || message.includes('403') || message.includes('api key') || message.includes('unauthorized')) return 'auth';
  if (message.includes('abort') || message.includes('timeout') || message.includes('timed out')) return 'timeout';
  return 'model';
}

/** An answer that says "there is nothing" is only allowed when the tables had
 *  nothing. The model told a visitor there was no ride from the university to
 *  the station while /transport listed exactly that trip (review, 23 Dec 2026),
 *  so a denial over a non-empty result is thrown away in favour of the rows. */
const DENIAL =
  /(مفيش|مافيش|لا يوجد|مش موجود|مفيش حاجة|no\s+.{0,24}(results?|matches?|rides?|offers?|listings?|published|available)|nothing\s+(published|available|matches?)|none\s+(published|available))/i;

function deniesWhatExists(text: string, found: number): boolean {
  return found > 0 && DENIAL.test(text);
}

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
    /* The conversation, the prompt and the answer all follow the language of the
       message. This line used to read the page locale, so an Arabic question on
       the English page was answered in English all the way through the model
       path (review, 23 Dec 2026). */
    const lang = langOf(message, locale);
    const ar = lang === 'ar';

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

    /* The same fast path the stream uses: the tables answer first, the model gets
       a couple of seconds to improve on it, and the answer is remembered for a
       minute. A question must never cost the visitor seven seconds (owner,
       22 Dec 2026). */
    /* A question about the asker's own order or sales reads their account, so it
       is answered before the shared cache and never stored in it: one visitor's
       order must never be another's answer (review, 23 Dec 2026). */
    const personal = await answerPersonal(prisma, message, lang, {
      userId: req.auth?.userId ?? null,
      role: req.auth?.role ?? null,
    });

    const key = cacheKey(message, locale);
    const cached = personal ? null : cacheGet(key);
    let answer: string | null = null;
    let citations: string[] = [];
    let items: Array<{ id: string; title: string; price: string | null; area: string | null }> = [];
    let path: string | null = null;
    let modelName = 'catalogue-rules';
    let source: 'catalogue' | 'model' = 'catalogue';

    const quick = personal ?? cached ?? (await answerFromCatalogue(prisma, message, lang));
    answer = quick.answer;
    citations = quick.citations;
    items = quick.items;
    path = quick.path;

    /* A price question with no match is a finished answer. Letting the model
       improve on it produced "there is nothing exactly, but the closest is…"
       followed by rows outside the range (review, 23 Dec 2026). */
    const strictEmpty = parsePriceRange(message) !== null && quick.items.length === 0;
    if (!cached && !personal && !strictEmpty) {
      const config = providerFromEnv({
        AI_PROVIDER: env.aiProvider ?? undefined,
        AI_API_KEY: env.aiApiKey ?? undefined,
        AI_MODEL: env.aiModel ?? undefined,
      });
      if (config) {
        try {
          const history = await prisma.aiMessage.findMany({
            where: { conversationId: thread.id },
            orderBy: { createdAt: 'asc' },
            take: 6,
            select: { role: true, content: true },
          });
          const modelAnswer = await Promise.race([
            askAgent({
              prisma,
              config,
              message,
              history,
              userId: req.auth?.userId ?? null,
              role: req.auth?.role ?? null,
              locale: lang,
              /* Three rounds, the agent's own default: one round means a model
                 that looks something up never gets to speak, and every such
                 question fell back to the catalogue (deploy log, 22 Dec 2026). */
              maxRounds: 3,
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
          ]);
          if (modelAnswer?.text) {
            /* An answer with no citations and numbers in it cannot be backed by
               cards, so the catalogue answer stands instead: a sentence and a
               set of cards must describe the same rows (review, 23 Dec 2026). */
            const mentionsNumbers = /\d/.test(modelAnswer.text);
            if (deniesWhatExists(modelAnswer.text, items.length)) {
              /* The rows exist; the answer says they do not. The rows win. */
              answer = quick.answer;
            } else if (mentionsNumbers && modelAnswer.citations.length === 0 && items.length > 0) {
              answer = quick.answer;
            } else {
              answer = modelAnswer.text;
              modelName = modelAnswer.model;
              source = 'model';
              if (modelAnswer.citations.length) {
                citations = modelAnswer.citations;
                const named = await cardsByIds(prisma, citations, ar);
                items = named.length ? named : cardsFor(items, citations, true);
              } else {
                items = cardsFor(items, citations, true);
              }
            }
          }
        } catch (error) {
          logger.warn('assistant_model_fallback', { reason: failureReason(error), message: (error as Error).message });
        }
      }
      cacheSet(key, { answer, path, citations, items, service: quick.service, model: modelName });
    }

    if (answer === null) {
      answer = ar ? 'مش قادر أجاوب دلوقتي. جرّب تاني.' : 'I cannot answer just now. Try again.';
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
        model: modelName,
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
      /* Who wrote this answer. A client that shows the difference must be able
         to: the catalogue answer is real, but it is not the model (owner,
         22 Dec 2026). */
      source,
      model: modelName,
    });
  }),
);

/**
 * The same assistant, answered while it is still being written.
 *
 * The catalogue answers in milliseconds, so that answer goes out first and the
 * screen has something to read before a second has passed. The model then gets a
 * short window to improve on it, and if it does the answer is replaced in place.
 * A slow model costs the visitor a refinement, never the wait (owner, 22 Dec 2026).
 */
/* A stream that stalls leaves the reader waiting with no answer and no error.
   The route ends itself if nothing has been written for fifteen seconds, and a
   heartbeat every five tells the client the connection is alive (review,
   22 Dec 2026). */
const STREAM_IDLE_MS = 15_000;
const STREAM_HEARTBEAT_MS = 5_000;

aiRouter.post(
  '/ai/stream',
  attachAuth,
  sensitiveLimit({ windowMs: 60_000, limit: 30, name: 'ai-stream' }),
  asyncHandler(async (req, res) => {
    const input = askInput.safeParse(req.body);
    if (!input.success) throw HttpError.validation(input.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const started = Date.now();
    const { message, locale } = input.data;
    const lang = langOf(message, locale);

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

    /* The heartbeat keeps a quiet connection alive, and the idle timer ends a
       stream that nothing is writing to. Both are cleared when the answer is
       done, so no timer outlives the response. */
    let lastWrite = Date.now();
    const heartbeat = setInterval(() => {
      if (Date.now() - lastWrite > STREAM_IDLE_MS) {
        logger.warn('assistant_stream_idle_closed', { idleMs: Date.now() - lastWrite });
        clearInterval(heartbeat);
        res.end();
        return;
      }
      res.write(': keep-alive\n\n');
    }, STREAM_HEARTBEAT_MS);
    const originalWrite = res.write.bind(res);
    res.write = ((chunk: unknown, ...rest: unknown[]) => {
      lastWrite = Date.now();
      return (originalWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof res.write;
    res.on('close', () => clearInterval(heartbeat));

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
          locale: lang === 'ar' ? 'AR' : 'EN',
          title: message.slice(0, 60),
        },
      }));
    send('start', { conversationId: thread.id });

    /* The stream answers in the message's language too: the same rule, one
       function, so the two routes cannot drift (review, 23 Dec 2026). */
    const personal = await answerPersonal(prisma, message, lang, {
      userId: req.auth?.userId ?? null,
      role: req.auth?.role ?? null,
    });
    if (personal) {
      send('answer', { ...personal, stage: 'final', source: 'catalogue', ms: Date.now() - started });
      send('done', { conversationId: thread.id, ms: Date.now() - started });
      res.end();
      return;
    }

    const key = cacheKey(message, locale);
    const cached = cacheGet(key);
    if (cached) {
      send('answer', { ...cached, stage: 'final', cached: true });
      send('done', { conversationId: thread.id, cached: true, ms: Date.now() - started });
      res.end();
      return;
    }

    /* First: the tables. This is the answer most questions deserve. */
    const quick = await answerFromCatalogue(prisma, message, lang);
    send('answer', { ...quick, stage: 'quick', source: 'catalogue', ms: Date.now() - started });

    /* Then the model, for a couple of seconds at most. */
    let final = quick as typeof quick & { model?: string; source?: 'catalogue' | 'model' };
    const config = providerFromEnv({
      AI_PROVIDER: env.aiProvider ?? undefined,
      AI_API_KEY: env.aiApiKey ?? undefined,
      AI_MODEL: env.aiModel ?? undefined,
    });
    const strictEmptyStream = parsePriceRange(message) !== null && quick.items.length === 0;
    if (config && !strictEmptyStream) {
      try {
        const history = await prisma.aiMessage.findMany({
          where: { conversationId: thread.id },
          orderBy: { createdAt: 'asc' },
          take: 6,
          select: { role: true, content: true },
        });
        /* Eight seconds on the stream, not two and a half: the reader already
           has the catalogue answer on screen, so the model has room to think
           and replace it instead of losing a race it never had (owner, 22 Dec
           2026). */
        const modelAnswer = await Promise.race([
          askAgent({
            prisma,
            config,
            message,
            history,
            userId: req.auth?.userId ?? null,
            role: req.auth?.role ?? null,
            locale: lang,
            maxRounds: 3,
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
        ]);
        if (modelAnswer?.text && !deniesWhatExists(modelAnswer.text, quick.items.length)) {
          final = {
            answer: modelAnswer.text,
            path: quick.path,
            citations: modelAnswer.citations.length ? modelAnswer.citations : quick.citations,
            items: modelAnswer.citations.length
              ? (await cardsByIds(prisma, modelAnswer.citations, lang === 'ar'))
              : cardsFor(quick.items, quick.citations, true),
            service: quick.service,
            model: modelAnswer.model,
            source: 'model',
          };
          send('answer', { ...final, stage: 'final', ms: Date.now() - started });
        } else {
          logger.warn('assistant_stream_slow', { reason: 'timeout', budgetMs: 8000 });
        }
      } catch (error) {
        logger.warn('assistant_stream_fallback', { reason: failureReason(error), message: (error as Error).message });
      }
    }

    cacheSet(key, final);
    await prisma.aiMessage.create({ data: { conversationId: thread.id, role: 'USER', content: message } }).catch(() => {});
    await prisma.aiMessage
      .create({
        data: {
          conversationId: thread.id,
          role: 'ASSISTANT',
          content: final.answer,
          citations: final.citations.length ? final.citations : undefined,
        },
      })
      .catch(() => {});
    await prisma.aiUsageLog
      .create({
        data: {
          userId: req.auth?.userId ?? null,
          conversationId: thread.id,
          feature: 'sahl_assistant_stream',
          model: final.model ?? 'catalogue-rules',
          inputTokens: Math.ceil(message.length / 4),
          outputTokens: Math.ceil(final.answer.length / 4),
          latencyMs: Date.now() - started,
        },
      })
      .catch(() => {});
    send('done', { conversationId: thread.id, path: final.path, citations: final.citations, items: final.items, ms: Date.now() - started });
    res.end();
  }),
);

/**
 * Hand the conversation to a person.
 *
 * The assistant answers from the catalogue and says so when it finds nothing.
 * When it cannot help — or when the student asks for a human — the conversation
 * is marked for the support desk and the student keeps writing in the same
 * thread; nothing is copied to another channel and no message is lost.
 */
aiRouter.post(
  '/ai/escalate',
  attachAuth,
  sensitiveLimit({ windowMs: 60_000, limit: 5, name: 'ai-escalate' }),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    if (!req.auth) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in so the desk can answer you.');
    const input = z.object({ conversationId: z.string().trim().min(8).max(40), reason: z.string().trim().max(300).optional() }).parse(req.body);
    const conversation = await prisma.aiConversation.findFirst({
      where: { id: input.conversationId, userId: req.auth.userId },
      select: { id: true, needsHuman: true },
    });
    if (!conversation) throw HttpError.notFound('That conversation does not exist.');
    if (!conversation.needsHuman) {
      await prisma.aiConversation.update({
        where: { id: conversation.id },
        data: { needsHuman: true, escalatedAt: new Date(), title: input.reason ?? undefined },
      });
      await prisma.aiMessage.create({
        data: {
          conversationId: conversation.id,
          role: 'SYSTEM',
          content: 'حوّلنا المحادثة لفريق الدعم، وهم هيردوا عليك هنا في نفس الشات.',
        },
      });
    }
    sendData(res, { conversation: { id: conversation.id, needsHuman: true } });
  }),
);

/** The desk's queue: conversations waiting on a person, oldest first. */
aiRouter.get(
  '/admin/ai/escalations',
  attachAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    if (req.auth?.role !== 'ADMIN') throw new HttpError(403, 'FORBIDDEN', 'This area is for the support desk.');
    const rows = await prisma.aiConversation.findMany({
      where: { needsHuman: true },
      orderBy: { escalatedAt: 'asc' },
      take: 50,
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
    sendData(res, {
      conversations: rows.map((row) => ({
        id: row.id,
        title: row.title,
        escalatedAt: row.escalatedAt?.toISOString() ?? null,
        handledBy: row.handledBy,
        student: row.user ? { id: row.user.id, name: row.user.fullName, email: row.user.email } : null,
        recent: row.messages.map((m) => ({ role: m.role, content: m.content, createdAt: m.createdAt.toISOString() })).reverse(),
      })),
    });
  }),
);

/** An admin answers in the same thread, and can close it. */
aiRouter.post(
  '/admin/ai/escalations/:id/reply',
  attachAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    if (req.auth?.role !== 'ADMIN') throw new HttpError(403, 'FORBIDDEN', 'This area is for the support desk.');
    const input = z.object({ body: z.string().trim().min(1).max(2000), close: z.boolean().default(false) }).parse(req.body);
    const deskId = req.auth!.userId;
    const conversation = await prisma.aiConversation.findFirst({ where: { id: String(req.params.id), needsHuman: true } });
    if (!conversation) throw HttpError.notFound('That conversation is not waiting on anybody.');
    await prisma.$transaction(async (tx) => {
      await tx.aiMessage.create({
        data: { conversationId: conversation.id, role: 'ASSISTANT', fromDesk: true, content: input.body },
      });
      if (input.close) {
        await tx.aiConversation.update({
          where: { id: conversation.id },
          data: { needsHuman: false, handledBy: deskId, handledAt: new Date() },
        });
      }
      /* The person waiting has to hear that somebody answered: the reply used to
         sit in a thread he would only find by coming back to look. */
      if (conversation.userId) {
        await tx.notification.create({
          data: {
            userId: conversation.userId,
            type: 'SYSTEM',
            titleAr: 'حد من فريق سهل رد عليك',
            titleEn: 'Someone from the SAHL desk replied',
            bodyAr: input.body.slice(0, 200),
            bodyEn: input.body.slice(0, 200),
          },
        });
      }
    });
    sendData(res, { conversation: { id: conversation.id, needsHuman: !input.close } });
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
        messages: row.messages.map((m) => ({ id: m.id, role: m.role, fromDesk: m.fromDesk, content: m.content, createdAt: m.createdAt })),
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
