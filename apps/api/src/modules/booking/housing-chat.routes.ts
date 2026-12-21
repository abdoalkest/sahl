import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { sensitiveLimit } from '../../lib/rate-limit.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The chat on a housing page.
 *
 * One thread per (unit, student): a student who comes back to the same unit
 * continues the conversation instead of opening a second one. Only the two
 * people in it can read it or write to it — the student who asked and the owner
 * whose listing it is. Nobody else, including another student who asked about
 * the same unit, sees a word of it.
 */
export const housingChatRouter = Router();

const bodyInput = z.object({ body: z.string().trim().min(1).max(1000) });
const startInput = z.object({
  propertyId: z.string().trim().min(1).max(40),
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

/** The thread, if this account is one of its two people. Otherwise it does not exist. */
async function threadFor(
  prisma: NonNullable<ReturnType<typeof getPrisma>>,
  id: string,
  userId: string,
) {
  const thread = await prisma.housingThread.findFirst({
    where: { id, OR: [{ studentId: userId }, { ownerUserId: userId }] },
    include: {
      property: { select: { id: true, title: true, titleEn: true, area: true } },
      student: { select: { id: true, fullName: true, fullNameEn: true } },
      owner: { select: { id: true, fullName: true, fullNameEn: true } },
    },
  });
  if (!thread) throw HttpError.notFound('That conversation does not exist.');
  return thread;
}

const shapeThread = (
  thread: {
    id: string;
    lastMessageAt: Date;
    property: { id: string; title: string; titleEn: string | null; area: string };
    student: { id: string; fullName: string; fullNameEn: string | null };
    owner: { id: string; fullName: string; fullNameEn: string | null };
  },
  viewerId: string,
) => {
  const other = thread.student.id === viewerId ? thread.owner : thread.student;
  return {
    id: thread.id,
    property: { id: thread.property.id, title: thread.property.title, titleEn: thread.property.titleEn, area: thread.property.area },
    with: { id: other.id, name: other.fullName, nameEn: other.fullNameEn },
    lastMessageAt: thread.lastMessageAt.toISOString(),
  };
};

/* ------------------------------------------------------------- student side */

housingChatRouter.post(
  '/me/housing-threads',
  requireAuth,
  requireRole('STUDENT'),
  asyncHandler(async (req, res) => {
    const input = startInput.parse(req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;

    /* Only a unit a student can actually see is open for a conversation: a draft
       or a suspended listing answered with its title and its owner's name, which
       is a listing that was never published. */
    const property = await prisma.property.findUnique({
      where: { id: input.propertyId },
      select: { id: true, status: true, publishedAt: true, ownerProfile: { select: { userId: true } } },
    });
    if (
      !property ||
      property.status !== 'AVAILABLE' ||
      property.publishedAt === null ||
      property.publishedAt.getTime() > Date.now()
    ) {
      throw HttpError.notFound('That unit does not exist.');
    }
    if (property.ownerProfile.userId === studentId) {
      throw new HttpError(409, 'CONFLICT', 'This is your own listing.');
    }

    const thread = await prisma.$transaction(async (tx) => {
      const row = await tx.housingThread.upsert({
        where: { propertyId_studentId: { propertyId: property.id, studentId } },
        update: { lastMessageAt: new Date() },
        create: { propertyId: property.id, studentId, ownerUserId: property.ownerProfile.userId },
        include: {
          property: { select: { id: true, title: true, titleEn: true, area: true } },
          student: { select: { id: true, fullName: true, fullNameEn: true } },
          owner: { select: { id: true, fullName: true, fullNameEn: true } },
        },
      });
      await tx.housingMessage.create({ data: { threadId: row.id, senderId: studentId, body: input.body } });
      return row;
    });

    sendData(res, { thread: shapeThread(thread, studentId) }, 201);
  }),
);

housingChatRouter.get(
  '/me/housing-threads',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const threads = await prisma.housingThread.findMany({
      where: { OR: [{ studentId: userId }, { ownerUserId: userId }] },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
      include: {
        property: { select: { id: true, title: true, titleEn: true, area: true } },
        student: { select: { id: true, fullName: true, fullNameEn: true } },
        owner: { select: { id: true, fullName: true, fullNameEn: true } },
      },
    });
    sendData(res, { threads: threads.map((thread) => shapeThread(thread, userId)) });
  }),
);

housingChatRouter.get(
  '/me/housing-threads/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const messages = await prisma.housingMessage.findMany({
      where: { threadId: thread.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, senderId: true, body: true, readAt: true, createdAt: true },
    });
    /* Reading a conversation marks the other side's messages as read. */
    await prisma.housingMessage.updateMany({
      where: { threadId: thread.id, senderId: { not: userId }, readAt: null },
      data: { readAt: new Date() },
    });
    sendData(res, { thread: shapeThread(thread, userId), messages: messages.map((m) => shapeMessage(m, userId)) });
  }),
);

/* A thread is a conversation, not a mailbox: twenty messages a minute is more
   than a person types and far less than a script. */
const messageLimit = sensitiveLimit({ windowMs: 60_000, limit: 20, name: 'housing-message' });

housingChatRouter.post(
  '/me/housing-threads/:id/messages',
  requireAuth,
  messageLimit,
  asyncHandler(async (req, res) => {
    const input = bodyInput.parse(req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const message = await prisma.$transaction(async (tx) => {
      const row = await tx.housingMessage.create({ data: { threadId: thread.id, senderId: userId, body: input.body } });
      await tx.housingThread.update({ where: { id: thread.id }, data: { lastMessageAt: row.createdAt } });
      return row;
    });
    sendData(res, { message: shapeMessage(message, userId) }, 201);
  }),
);

/* --------------------------------------------------------------- owner side */

housingChatRouter.get(
  '/provider/housing-threads',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const threads = await prisma.housingThread.findMany({
      where: { ownerUserId: userId },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
      include: {
        property: { select: { id: true, title: true, titleEn: true, area: true } },
        student: { select: { id: true, fullName: true, fullNameEn: true } },
        owner: { select: { id: true, fullName: true, fullNameEn: true } },
      },
    });
    sendData(res, { threads: threads.map((thread) => shapeThread(thread, userId)) });
  }),
);

housingChatRouter.get(
  '/provider/housing-threads/:id',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const messages = await prisma.housingMessage.findMany({
      where: { threadId: thread.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, senderId: true, body: true, readAt: true, createdAt: true },
    });
    await prisma.housingMessage.updateMany({
      where: { threadId: thread.id, senderId: { not: userId }, readAt: null },
      data: { readAt: new Date() },
    });
    sendData(res, { thread: shapeThread(thread, userId), messages: messages.map((m) => shapeMessage(m, userId)) });
  }),
);

housingChatRouter.post(
  '/provider/housing-threads/:id/messages',
  requireAuth,
  messageLimit,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const input = bodyInput.parse(req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const message = await prisma.$transaction(async (tx) => {
      const row = await tx.housingMessage.create({ data: { threadId: thread.id, senderId: userId, body: input.body } });
      await tx.housingThread.update({ where: { id: thread.id }, data: { lastMessageAt: row.createdAt } });
      return row;
    });
    sendData(res, { message: shapeMessage(message, userId) }, 201);
  }),
);
