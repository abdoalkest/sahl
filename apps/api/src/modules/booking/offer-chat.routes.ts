import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { sensitiveLimit } from '../../lib/rate-limit.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The chat on an offer.
 *
 * The same conversation the housing pages have, for the shops: one thread per
 * (offer, student), readable only by the two people in it. A student asking
 * "is this still available" had nowhere to ask, and the shop answered questions
 * about orders on the phone or not at all (owner, 25 Dec 2026).
 */
export const offerChatRouter = Router();

const bodyInput = z.object({ body: z.string().trim().min(1).max(1000) });
const startInput = z.object({
  offerId: z.string().trim().min(1).max(40),
  body: z.string().trim().min(1).max(1000),
});

type Message = { id: string; senderId: string; body: string; readAt: Date | null; createdAt: Date };

const shapeMessage = (row: Message, viewerId: string) => ({
  id: row.id,
  mine: row.senderId === viewerId,
  body: row.body,
  readAt: row.readAt ? row.readAt.toISOString() : null,
  createdAt: row.createdAt.toISOString(),
});

const include = {
  offer: { select: { id: true, title: true, titleEn: true, price: true, restaurant: { select: { id: true, name: true, slug: true } } } },
  student: { select: { id: true, fullName: true, fullNameEn: true } },
  owner: { select: { id: true, fullName: true, fullNameEn: true } },
} as const;

const shapeThread = (
  thread: {
    id: string;
    lastMessageAt: Date;
    offer: { id: string; title: string; titleEn: string | null; price: unknown; restaurant: { id: string; name: string; slug: string } | null };
    student: { id: string; fullName: string; fullNameEn: string | null };
    owner: { id: string; fullName: string; fullNameEn: string | null };
  },
  viewerId: string,
) => {
  const other = thread.student.id === viewerId ? thread.owner : thread.student;
  return {
    id: thread.id,
    offer: {
      id: thread.offer.id,
      title: thread.offer.title,
      titleEn: thread.offer.titleEn,
      price: thread.offer.price === null || thread.offer.price === undefined ? null : String(thread.offer.price),
      shop: thread.offer.restaurant?.name ?? '',
      slug: thread.offer.restaurant?.slug ?? '',
    },
    with: { id: other.id, name: other.fullName, nameEn: other.fullNameEn },
    lastMessageAt: thread.lastMessageAt.toISOString(),
  };
};

async function threadFor(prisma: NonNullable<ReturnType<typeof getPrisma>>, id: string, userId: string) {
  const thread = await prisma.offerThread.findFirst({
    where: { id, OR: [{ studentId: userId }, { ownerUserId: userId }] },
    include,
  });
  if (!thread) throw HttpError.notFound('That conversation does not exist.');
  return thread;
}

const messageLimit = sensitiveLimit({ windowMs: 60_000, limit: 20, name: 'offer-message' });

/* ------------------------------------------------------------- student side */

offerChatRouter.post(
  '/me/offer-threads',
  requireAuth,
  requireRole('STUDENT'),
  asyncHandler(async (req, res) => {
    const input = startInput.parse(req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;

    /* Only an offer a student can actually see is open for a conversation. */
    const offer = await prisma.offer.findFirst({
      where: { id: input.offerId, status: 'APPROVED', restaurant: { isActive: true } },
      select: { id: true, restaurant: { select: { ownerId: true } } },
    });
    if (!offer || !offer.restaurant) throw HttpError.notFound('That offer does not exist.');
    if (offer.restaurant.ownerId === studentId) {
      throw new HttpError(409, 'CONFLICT', 'This is your own offer.');
    }

    const ownerUserId = offer.restaurant.ownerId;
    const thread = await prisma.$transaction(async (tx) => {
      const row = await tx.offerThread.upsert({
        where: { offerId_studentId: { offerId: offer.id, studentId } },
        update: { lastMessageAt: new Date() },
        create: { offerId: offer.id, studentId, ownerUserId },
        include,
      });
      await tx.offerMessage.create({ data: { threadId: row.id, senderId: studentId, body: input.body } });
      return row;
    });
    sendData(res, { thread: shapeThread(thread, studentId) }, 201);
  }),
);

offerChatRouter.get(
  '/me/offer-threads',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const threads = await prisma.offerThread.findMany({
      where: { OR: [{ studentId: userId }, { ownerUserId: userId }] },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
      include,
    });
    sendData(res, { threads: threads.map((thread) => shapeThread(thread, userId)) });
  }),
);

offerChatRouter.get(
  '/me/offer-threads/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const messages = await prisma.offerMessage.findMany({
      where: { threadId: thread.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, senderId: true, body: true, readAt: true, createdAt: true },
    });
    await prisma.offerMessage.updateMany({
      where: { threadId: thread.id, senderId: { not: userId }, readAt: null },
      data: { readAt: new Date() },
    });
    sendData(res, { thread: shapeThread(thread, userId), messages: messages.map((m) => shapeMessage(m, userId)) });
  }),
);

offerChatRouter.post(
  '/me/offer-threads/:id/messages',
  requireAuth,
  messageLimit,
  asyncHandler(async (req, res) => {
    const input = bodyInput.parse(req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const message = await prisma.$transaction(async (tx) => {
      const row = await tx.offerMessage.create({ data: { threadId: thread.id, senderId: userId, body: input.body } });
      await tx.offerThread.update({ where: { id: thread.id }, data: { lastMessageAt: row.createdAt } });
      return row;
    });
    sendData(res, { message: shapeMessage(message, userId) }, 201);
  }),
);

/* -------------------------------------------------------------- shop side */

offerChatRouter.get(
  '/provider/offer-threads',
  requireAuth,
  requireRole('RESTAURANT_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const threads = await prisma.offerThread.findMany({
      where: { ownerUserId: userId },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
      include,
    });
    sendData(res, { threads: threads.map((thread) => shapeThread(thread, userId)) });
  }),
);

offerChatRouter.get(
  '/provider/offer-threads/:id',
  requireAuth,
  requireRole('RESTAURANT_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const messages = await prisma.offerMessage.findMany({
      where: { threadId: thread.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, senderId: true, body: true, readAt: true, createdAt: true },
    });
    await prisma.offerMessage.updateMany({
      where: { threadId: thread.id, senderId: { not: userId }, readAt: null },
      data: { readAt: new Date() },
    });
    sendData(res, { thread: shapeThread(thread, userId), messages: messages.map((m) => shapeMessage(m, userId)) });
  }),
);

offerChatRouter.post(
  '/provider/offer-threads/:id/messages',
  requireAuth,
  requireRole('RESTAURANT_OWNER'),
  messageLimit,
  asyncHandler(async (req, res) => {
    const input = bodyInput.parse(req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const message = await prisma.$transaction(async (tx) => {
      const row = await tx.offerMessage.create({ data: { threadId: thread.id, senderId: userId, body: input.body } });
      await tx.offerThread.update({ where: { id: thread.id }, data: { lastMessageAt: row.createdAt } });
      return row;
    });
    sendData(res, { message: shapeMessage(message, userId) }, 201);
  }),
);
