import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth } from '../../middleware/auth.js';

/**
 * The things that belong to a service rather than to a listing: the
 * conversation about an order or a ride, the code a driver checks at the door,
 * the statement a provider reads at the end of the month, and the refund a
 * student asks for. Nothing here moves money; every route writes or reads a
 * record (owner, 23 Dec 2026).
 */

export const serviceRouter: Router = Router();
serviceRouter.use(requireAuth);

const money = (value: unknown) => (value === null || value === undefined ? null : String(value));
const period = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/* ------------------------------------------------------- conversations */

const openInput = z.object({ scope: z.enum(['ORDER', 'RIDE']), refId: z.string().trim().min(1).max(64) });
const messageInput = z.object({ body: z.string().trim().min(1).max(1200) });

/** Who is the other side of this order or ride, and may this account see it? */
async function counterpart(prisma: ReturnType<typeof getPrisma>, scope: 'ORDER' | 'RIDE', refId: string, userId: string) {
  if (!prisma) throw HttpError.databaseNotConfigured();
  if (scope === 'ORDER') {
    const order = await prisma.order.findUnique({
      where: { id: refId },
      select: { id: true, reference: true, studentId: true, restaurant: { select: { ownerId: true, name: true } } },
    });
    if (!order) throw HttpError.notFound('No such order.');
    return { studentId: order.studentId, providerUserId: order.restaurant.ownerId, reference: order.reference, title: order.restaurant.name, allowed: userId === order.studentId || userId === order.restaurant.ownerId };
  }
  const ride = await prisma.rideBooking.findUnique({
    where: { id: refId },
    select: { id: true, reference: true, studentId: true, trip: { select: { originLabel: true, destinationLabel: true, driverProfile: { select: { userId: true } } } } },
  });
  if (!ride) throw HttpError.notFound('No such booking.');
  const providerUserId = ride.trip.driverProfile.userId;
  return { studentId: ride.studentId, providerUserId, reference: ride.reference, title: `${ride.trip.originLabel} ← ${ride.trip.destinationLabel}`, allowed: userId === ride.studentId || userId === providerUserId };
}

serviceRouter.post(
  '/threads/open',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const parsed = openInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const side = await counterpart(prisma, parsed.data.scope, parsed.data.refId, req.auth!.userId);
    if (!side.allowed) throw new HttpError(403, 'FORBIDDEN', 'That conversation is not yours.');
    const thread = await prisma.serviceThread.upsert({
      where: { scope_refId_studentId: { scope: parsed.data.scope, refId: parsed.data.refId, studentId: side.studentId } },
      update: { lastMessageAt: new Date() },
      create: { scope: parsed.data.scope, refId: parsed.data.refId, studentId: side.studentId, providerUserId: side.providerUserId },
    });
    sendData(res, { thread: { id: thread.id, scope: thread.scope, refId: thread.refId, title: side.title, reference: side.reference } });
  }),
);

serviceRouter.get(
  '/threads',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const threads = await prisma.serviceThread.findMany({
      where: { OR: [{ studentId: userId }, { providerUserId: userId }] },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
      include: { messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { body: true, createdAt: true, senderId: true } } },
    });
    sendData(res, {
      threads: threads.map((thread) => ({
        id: thread.id,
        scope: thread.scope,
        refId: thread.refId,
        mine: thread.studentId === userId,
        lastMessage: thread.messages[0]?.body ?? null,
        lastAt: thread.messages[0]?.createdAt?.toISOString() ?? thread.createdAt.toISOString(),
      })),
    });
  }),
);

serviceRouter.get(
  '/threads/:id',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const thread = await prisma.serviceThread.findUnique({
      where: { id: String(req.params.id) },
      include: { messages: { orderBy: { createdAt: 'asc' }, take: 200 } },
    });
    if (!thread) throw HttpError.notFound('No such conversation.');
    if (thread.studentId !== userId && thread.providerUserId !== userId) {
      throw new HttpError(403, 'FORBIDDEN', 'That conversation is not yours.');
    }
    sendData(res, {
      thread: { id: thread.id, scope: thread.scope, refId: thread.refId, mine: thread.studentId === userId },
      messages: thread.messages.map((message) => ({
        id: message.id,
        body: message.body,
        mine: message.senderId === userId,
        createdAt: message.createdAt.toISOString(),
      })),
    });
  }),
);

serviceRouter.post(
  '/threads/:id/messages',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const parsed = messageInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const userId = req.auth!.userId;
    const thread = await prisma.serviceThread.findUnique({ where: { id: String(req.params.id) } });
    if (!thread) throw HttpError.notFound('No such conversation.');
    if (thread.studentId !== userId && thread.providerUserId !== userId) {
      throw new HttpError(403, 'FORBIDDEN', 'That conversation is not yours.');
    }
    const message = await prisma.serviceMessage.create({ data: { threadId: thread.id, senderId: userId, body: parsed.data.body } });
    await prisma.serviceThread.update({ where: { id: thread.id }, data: { lastMessageAt: new Date() } });
    sendData(res, { message: { id: message.id, body: message.body, mine: true, createdAt: message.createdAt.toISOString() } }, 201);
  }),
);

/* ------------------------------------------------------------ the ride */

/** What a student sees before a ride: the seat, the code, and how long left. */
serviceRouter.get(
  '/me/rides/upcoming',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const now = new Date();
    const bookings = await prisma.rideBooking.findMany({
      where: { studentId: req.auth!.userId, preview: false, status: { in: ['REQUESTED', 'ACCEPTED'] }, trip: { departAt: { gt: now } } },
      orderBy: { trip: { departAt: 'asc' } },
      take: 10,
      select: {
        id: true, reference: true, status: true, seats: true, boardingCode: true, boardedAt: true,
        trip: { select: { originLabel: true, destinationLabel: true, departAt: true } },
      },
    });
    sendData(res, {
      rides: bookings.map((booking) => ({
        id: booking.id,
        reference: booking.reference,
        status: booking.status,
        seats: booking.seats,
        boardingCode: booking.boardingCode,
        boarded: booking.boardedAt !== null,
        origin: booking.trip.originLabel,
        destination: booking.trip.destinationLabel,
        departAt: booking.trip.departAt.toISOString(),
        minutesLeft: Math.max(0, Math.round((booking.trip.departAt.getTime() - now.getTime()) / 60000)),
      })),
    });
  }),
);

const boardInput = z.object({ code: z.string().trim().min(4).max(12) });

/** The driver checks the code the student reads out, and the seat is boarded. */
serviceRouter.post(
  '/provider/ride-bookings/:id/board',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const parsed = boardInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const userId = req.auth!.userId;
    const booking = await prisma.rideBooking.findFirst({
      where: { id: String(req.params.id), trip: { driverProfile: { userId } } },
      select: { id: true, boardingCode: true, status: true, boardedAt: true },
    });
    if (!booking) throw HttpError.notFound('That booking is not on one of your trips.');
    if (booking.boardedAt) throw new HttpError(409, 'CONFLICT', 'That seat is already boarded.');
    if (booking.boardingCode !== parsed.data.code.trim().toUpperCase()) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That code does not match this seat.');
    }
    await prisma.rideBooking.update({ where: { id: booking.id }, data: { boardedAt: new Date() } });
    sendData(res, { booking: { id: booking.id, boarded: true } });
  }),
);

serviceRouter.post(
  '/provider/ride-bookings/:id/no-show',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const booking = await prisma.rideBooking.findFirst({
      where: { id: String(req.params.id), trip: { driverProfile: { userId } } },
      select: { id: true, status: true, boardedAt: true },
    });
    if (!booking) throw HttpError.notFound('That booking is not on one of your trips.');
    if (booking.boardedAt) throw new HttpError(409, 'CONFLICT', 'A boarded seat cannot be marked as a no-show.');
    if (!['ACCEPTED', 'REQUESTED'].includes(booking.status)) throw new HttpError(409, 'CONFLICT', 'That booking is already finished.');
    await prisma.rideBooking.update({ where: { id: booking.id }, data: { status: 'NO_SHOW', noShowAt: new Date() } });
    sendData(res, { booking: { id: booking.id, status: 'NO_SHOW' } });
  }),
);

/* -------------------------------------------------------- the statement */

/** Every line a provider earned in a month, and what the platform kept. */
serviceRouter.get(
  '/provider/statements',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const wanted = typeof req.query.period === 'string' ? req.query.period : period(new Date());
    /* One statement per shop: an owner with four places reads four sets of
       numbers, not a total that hides which one is losing money (owner, 23 Dec
       2026). */
    const shops = await prisma.restaurant.findMany({ where: { ownerId: userId }, select: { id: true, name: true } });
    const shopId = typeof req.query.restaurantId === 'string' ? req.query.restaurantId : undefined;
    if (shopId && !shops.some((shop) => shop.id === shopId)) throw new HttpError(403, 'FORBIDDEN', 'That shop is not yours.');
    const lines = await statementLines(userId, wanted, shopId);
    const payouts = await prisma.payout.findMany({ where: { providerUserId: userId, period: wanted }, orderBy: { createdAt: 'asc' } });
    const sum = (key: 'gross' | 'commission' | 'net') => lines.reduce((total, line) => total + Number(line[key]), 0);
    sendData(res, {
      period: wanted,
      totals: { gross: sum('gross').toFixed(2), commission: sum('commission').toFixed(2), net: sum('net').toFixed(2), count: lines.length },
      shops: shops.map((shop) => ({ id: shop.id, name: shop.name })),
      restaurantId: shopId ?? null,
      lines: lines.map((line) => ({
        id: line.id, kind: line.kind, reference: line.reference, occurredAt: line.occurredAt.toISOString(),
        gross: line.gross.toFixed(2), commission: line.commission.toFixed(2), net: line.net.toFixed(2),
      })),
      payouts: payouts.map((payout) => ({ id: payout.id, amount: payout.amount.toFixed(2), status: payout.status, paidAt: payout.paidAt?.toISOString() ?? null })),
    });
  }),
);

serviceRouter.get(
  '/provider/statements.csv',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const wanted = typeof req.query.period === 'string' ? req.query.period : period(new Date());
    const shopId = typeof req.query.restaurantId === 'string' ? req.query.restaurantId : undefined;
    /* The file is the screen. It used to export every shop's rows whatever the
       filter said, so an owner who picked «كشري النيل» got four shops in the
       download (deploy review, 23 Dec 2026). */
    const shops = await prisma.restaurant.findMany({ where: { ownerId: userId }, select: { id: true } });
    if (shopId && !shops.some((shop) => shop.id === shopId)) throw new HttpError(403, 'FORBIDDEN', 'That shop is not yours.');
    const lines = await statementLines(userId, wanted, shopId);
    const rows = [['period', 'kind', 'reference', 'occurredAt', 'gross', 'commission', 'net']];
    for (const line of lines) {
      rows.push([wanted, line.kind, line.reference, line.occurredAt.toISOString(), line.gross.toFixed(2), line.commission.toFixed(2), line.net.toFixed(2)]);
    }
    /* A reference or a note with a comma in it would split a row in two, so each
       cell is quoted when it needs to be. */
    const cell = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="sahl-statement-${wanted}.csv"`);
    res.send(rows.map((row) => row.map(cell).join(',')).join('\n'));
  }),
);

/**
 * The month's lines for one provider, narrowed to one shop when a shop is
 * asked for. Both the screen and the CSV read through here, so the two can
 * never disagree about what the statement says (deploy review, 23 Dec 2026).
 */
async function statementLines(providerUserId: string, wanted: string, shopId?: string) {
  const prisma = getPrisma();
  if (!prisma) return [];
  await buildStatementLines(providerUserId, wanted, shopId);
  const all = await prisma.statementLine.findMany({
    where: { providerUserId, period: wanted },
    orderBy: { occurredAt: 'asc' },
  });
  if (!shopId) return all;
  const orderIds = all.filter((line) => line.kind === 'ORDER').map((line) => line.refId);
  if (orderIds.length === 0) return [];
  const rows = await prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, restaurantId: true } });
  const orderShop = new Map(rows.map((row) => [row.id, row.restaurantId]));
  return all.filter((line) => line.kind === 'ORDER' && orderShop.get(line.refId) === shopId);
}

/** The platform's share. One number, one place. */
const COMMISSION_PERCENT = 10;

/**
 * Writes the month's lines from the orders and rides that finished in it.
 *
 * Idempotent by construction: each line is keyed by what it came from, so
 * reading a statement twice never doubles it (owner, 23 Dec 2026).
 */
async function buildStatementLines(providerUserId: string, wanted: string, shopId?: string): Promise<void> {
  const prisma = getPrisma();
  if (!prisma) return;
  const [year, month] = wanted.split('-').map(Number);
  if (!year || !month) return;
  const from = new Date(year, month - 1, 1);
  const to = new Date(year, month, 1);

  /* An owner can run more than one place: the statement is for the person, not
     for the first restaurant the query happens to return (owner, 23 Dec 2026). */
  const restaurants = await prisma.restaurant.findMany({ where: { ownerId: providerUserId }, select: { id: true } });
  const driver = await prisma.driverProfile.findUnique({ where: { userId: providerUserId }, select: { id: true } });

  const shopIds = shopId ? [shopId] : restaurants.map((row) => row.id);
  const orders = shopIds.length > 0
    ? await prisma.order.findMany({
        where: { restaurantId: { in: shopIds }, status: 'COMPLETED', preview: false, completedAt: { gte: from, lt: to } },
        select: { id: true, reference: true, total: true, completedAt: true },
      })
    : [];
  const rides = driver
    ? await prisma.rideBooking.findMany({
        where: { trip: { driverProfileId: driver.id }, status: 'COMPLETED', preview: false, updatedAt: { gte: from, lt: to } },
        select: { id: true, reference: true, totalAmount: true, updatedAt: true },
      })
    : [];

  for (const order of orders) {
    const gross = Number(order.total);
    await prisma.statementLine.upsert({
      where: { kind_refId: { kind: 'ORDER', refId: order.id } },
      update: {},
      create: {
        providerUserId, period: wanted, kind: 'ORDER', refId: order.id, reference: order.reference,
        gross: gross.toFixed(2), commission: ((gross * COMMISSION_PERCENT) / 100).toFixed(2),
        net: (gross - (gross * COMMISSION_PERCENT) / 100).toFixed(2),
        occurredAt: order.completedAt ?? new Date(),
      },
    });
  }
  for (const ride of rides) {
    const gross = Number(ride.totalAmount);
    await prisma.statementLine.upsert({
      where: { kind_refId: { kind: 'RIDE', refId: ride.id } },
      update: {},
      create: {
        providerUserId, period: wanted, kind: 'RIDE', refId: ride.id, reference: ride.reference,
        gross: gross.toFixed(2), commission: ((gross * COMMISSION_PERCENT) / 100).toFixed(2),
        net: (gross - (gross * COMMISSION_PERCENT) / 100).toFixed(2),
        occurredAt: ride.updatedAt,
      },
    });
  }
}

/* ------------------------------------------------------------ the refund */

const refundInput = z.object({
  kind: z.enum(['ORDER', 'RIDE']),
  refId: z.string().trim().min(1).max(64),
  amount: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/),
  method: z.enum(['CASH', 'WALLET', 'BANK']).default('CASH'),
  reason: z.string().trim().min(5).max(600),
});

serviceRouter.post(
  '/me/refunds',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const parsed = refundInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const userId = req.auth!.userId;
    const owns = parsed.data.kind === 'ORDER'
      ? await prisma.order.findFirst({ where: { id: parsed.data.refId, studentId: userId }, select: { id: true } })
      : await prisma.rideBooking.findFirst({ where: { id: parsed.data.refId, studentId: userId }, select: { id: true } });
    if (!owns) throw HttpError.notFound('That is not one of your transactions.');
    const refund = await prisma.refundRequest.create({
      data: {
        reference: `SAHL-R-${randomBytes(5).toString('hex').toUpperCase()}`,
        kind: parsed.data.kind,
        refId: parsed.data.refId,
        studentId: userId,
        amount: parsed.data.amount,
        method: parsed.data.method,
        reason: parsed.data.reason,
      },
    });
    sendData(res, { refund: { id: refund.id, reference: refund.reference, status: refund.status, amount: refund.amount.toFixed(2) } }, 201);
  }),
);

serviceRouter.get(
  '/me/refunds',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const refunds = await prisma.refundRequest.findMany({ where: { studentId: req.auth!.userId }, orderBy: { createdAt: 'desc' }, take: 50 });
    sendData(res, {
      refunds: refunds.map((refund) => ({
        id: refund.id, reference: refund.reference, kind: refund.kind, amount: refund.amount.toFixed(2),
        method: refund.method, status: refund.status, reason: refund.reason,
        createdAt: refund.createdAt.toISOString(), decidedAt: refund.decidedAt?.toISOString() ?? null,
        note: refund.decisionNote,
      })),
    });
  }),
);

const decisionInput = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'PAID']),
  note: z.string().trim().max(400).optional(),
});

serviceRouter.post(
  '/admin/refunds/:id/decision',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    if (req.auth!.role !== 'ADMIN') throw new HttpError(403, 'FORBIDDEN', 'The desk decides refunds.');
    const parsed = decisionInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const refund = await prisma.refundRequest.findUnique({ where: { id: String(req.params.id) } });
    if (!refund) throw HttpError.notFound('No such refund request.');
    const updated = await prisma.refundRequest.update({
      where: { id: refund.id },
      data: {
        status: parsed.data.decision,
        decisionNote: parsed.data.note ?? null,
        decidedById: req.auth!.userId,
        decidedAt: new Date(),
        paidAt: parsed.data.decision === 'PAID' ? new Date() : refund.paidAt,
      },
    });
    sendData(res, { refund: { id: updated.id, status: updated.status } });
  }),
);

serviceRouter.get(
  '/admin/refunds',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    if (req.auth!.role !== 'ADMIN') throw new HttpError(403, 'FORBIDDEN', 'The desk reads refunds.');
    const refunds = await prisma.refundRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    sendData(res, {
      refunds: refunds.map((refund) => ({
        id: refund.id, reference: refund.reference, kind: refund.kind, amount: refund.amount.toFixed(2),
        status: refund.status, reason: refund.reason, createdAt: refund.createdAt.toISOString(),
      })),
    });
  }),
);

/* ------------------------------------------------------------ the receipt */

serviceRouter.get(
  '/me/receipts/:kind/:id',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const kind = String(req.params.kind).toUpperCase();
    const id = String(req.params.id);
    const userId = req.auth!.userId;
    if (kind === 'ORDER') {
      const order = await prisma.order.findFirst({
        where: { id, studentId: userId },
        include: { items: true, restaurant: { select: { name: true, area: true } } },
      });
      if (!order) throw HttpError.notFound('No such order.');
      sendData(res, {
        receipt: {
          kind: 'ORDER', reference: order.reference, title: order.restaurant.name, place: order.restaurant.area,
          at: order.createdAt.toISOString(), status: order.status, total: money(order.total), currency: order.currency,
          lines: order.items.map((item) => ({ label: item.titleSnapshot, quantity: item.quantity, amount: money(item.lineTotal) })),
        },
      });
      return;
    }
    const booking = await prisma.rideBooking.findFirst({
      where: { id, studentId: userId },
      include: { trip: { select: { originLabel: true, destinationLabel: true, departAt: true } } },
    });
    if (!booking) throw HttpError.notFound('No such booking.');
    sendData(res, {
      receipt: {
        kind: 'RIDE', reference: booking.reference, title: `${booking.trip.originLabel} ← ${booking.trip.destinationLabel}`,
        place: booking.trip.destinationLabel, at: booking.trip.departAt.toISOString(), status: booking.status,
        total: money(booking.totalAmount), currency: 'EGP',
        lines: [{ label: `${booking.seats} × seat`, quantity: booking.seats, amount: money(booking.totalAmount) }],
      },
    });
  }),
);
