import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { sensitiveLimit } from '../../lib/rate-limit.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The chat on a ride.
 *
 * A student asking a driver "is the seat still free, and where exactly do you
 * stop" had a WhatsApp button and nothing else: when the driver publishes no
 * number there was no way to ask anything at all. This is the same conversation
 * the housing pages and the shops have, for the rides (owner, 25 Dec 2026).
 */
export const tripChatRouter = Router();

const bodyInput = z.object({ body: z.string().trim().min(1).max(1000) });
const startInput = z.object({
  tripId: z.string().trim().min(1).max(40),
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
  trip: { select: { id: true, originLabel: true, destinationLabel: true, departAt: true, seatPrice: true } },
  student: { select: { id: true, fullName: true, fullNameEn: true } },
  driver: { select: { id: true, fullName: true, fullNameEn: true } },
} as const;

const shapeThread = (
  thread: {
    id: string;
    lastMessageAt: Date;
    trip: { id: string; originLabel: string; destinationLabel: string; departAt: Date; seatPrice: unknown };
    student: { id: string; fullName: string; fullNameEn: string | null };
    driver: { id: string; fullName: string; fullNameEn: string | null };
  },
  viewerId: string,
) => {
  const other = thread.student.id === viewerId ? thread.driver : thread.student;
  return {
    id: thread.id,
    trip: {
      id: thread.trip.id,
      from: thread.trip.originLabel,
      to: thread.trip.destinationLabel,
      departAt: thread.trip.departAt.toISOString(),
      price: thread.trip.seatPrice === null || thread.trip.seatPrice === undefined ? null : String(thread.trip.seatPrice),
    },
    with: { id: other.id, name: other.fullName, nameEn: other.fullNameEn },
    lastMessageAt: thread.lastMessageAt.toISOString(),
  };
};

async function threadFor(prisma: NonNullable<ReturnType<typeof getPrisma>>, id: string, userId: string) {
  const thread = await prisma.tripThread.findFirst({
    where: { id, OR: [{ studentId: userId }, { driverUserId: userId }] },
    include,
  });
  if (!thread) throw HttpError.notFound('That conversation does not exist.');
  return thread;
}

const messageLimit = sensitiveLimit({ windowMs: 60_000, limit: 20, name: 'trip-message' });

/* ------------------------------------------------------------- student side */

tripChatRouter.post(
  '/me/trip-threads',
  requireAuth,
  requireRole('STUDENT'),
  asyncHandler(async (req, res) => {
    const input = startInput.parse(req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;

    /* Only a ride a student can actually book is open for a conversation. */
    const trip = await prisma.rideTrip.findFirst({
      where: { id: input.tripId, status: { in: ['PUBLISHED', 'FULL'] }, departAt: { gt: new Date() } },
      select: { id: true, driverProfile: { select: { userId: true } } },
    });
    if (!trip) throw HttpError.notFound('That ride does not exist.');
    if (trip.driverProfile.userId === studentId) {
      throw new HttpError(409, 'CONFLICT', 'This is your own ride.');
    }
    const driverUserId = trip.driverProfile.userId;

    const thread = await prisma.$transaction(async (tx) => {
      const row = await tx.tripThread.upsert({
        where: { tripId_studentId: { tripId: trip.id, studentId } },
        update: { lastMessageAt: new Date() },
        create: { tripId: trip.id, studentId, driverUserId },
        include,
      });
      await tx.tripMessage.create({ data: { threadId: row.id, senderId: studentId, body: input.body } });
      return row;
    });
    sendData(res, { thread: shapeThread(thread, studentId) }, 201);
  }),
);

tripChatRouter.get(
  '/me/trip-threads',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const threads = await prisma.tripThread.findMany({
      where: { OR: [{ studentId: userId }, { driverUserId: userId }] },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
      include,
    });
    sendData(res, { threads: threads.map((thread) => shapeThread(thread, userId)) });
  }),
);

tripChatRouter.get(
  '/me/trip-threads/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const messages = await prisma.tripMessage.findMany({
      where: { threadId: thread.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, senderId: true, body: true, readAt: true, createdAt: true },
    });
    await prisma.tripMessage.updateMany({
      where: { threadId: thread.id, senderId: { not: userId }, readAt: null },
      data: { readAt: new Date() },
    });
    sendData(res, { thread: shapeThread(thread, userId), messages: messages.map((m) => shapeMessage(m, userId)) });
  }),
);

tripChatRouter.post(
  '/me/trip-threads/:id/messages',
  requireAuth,
  messageLimit,
  asyncHandler(async (req, res) => {
    const input = bodyInput.parse(req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const message = await prisma.$transaction(async (tx) => {
      const row = await tx.tripMessage.create({ data: { threadId: thread.id, senderId: userId, body: input.body } });
      await tx.tripThread.update({ where: { id: thread.id }, data: { lastMessageAt: row.createdAt } });
      return row;
    });
    sendData(res, { message: shapeMessage(message, userId) }, 201);
  }),
);

/* ------------------------------------------------------------ driver side */

tripChatRouter.get(
  '/provider/trip-threads',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const threads = await prisma.tripThread.findMany({
      where: { driverUserId: userId },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
      include,
    });
    sendData(res, { threads: threads.map((thread) => shapeThread(thread, userId)) });
  }),
);

tripChatRouter.get(
  '/provider/trip-threads/:id',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const messages = await prisma.tripMessage.findMany({
      where: { threadId: thread.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: { id: true, senderId: true, body: true, readAt: true, createdAt: true },
    });
    await prisma.tripMessage.updateMany({
      where: { threadId: thread.id, senderId: { not: userId }, readAt: null },
      data: { readAt: new Date() },
    });
    sendData(res, { thread: shapeThread(thread, userId), messages: messages.map((m) => shapeMessage(m, userId)) });
  }),
);

tripChatRouter.post(
  '/provider/trip-threads/:id/messages',
  requireAuth,
  requireRole('DRIVER'),
  messageLimit,
  asyncHandler(async (req, res) => {
    const input = bodyInput.parse(req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await threadFor(prisma, String(req.params.id), userId);
    const message = await prisma.$transaction(async (tx) => {
      const row = await tx.tripMessage.create({ data: { threadId: thread.id, senderId: userId, body: input.body } });
      await tx.tripThread.update({ where: { id: thread.id }, data: { lastMessageAt: row.createdAt } });
      return row;
    });
    sendData(res, { message: shapeMessage(message, userId) }, 201);
  }),
);
