import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireVerified } from '../../middleware/auth.js';

/**
 * The things that belong to a service rather than to a listing: the
 * conversation about an order or a ride, the code a driver checks at the door,
 * the statement a provider reads at the end of the month, and the refund a
 * student asks for. Nothing here moves money; every route writes or reads a
 * record (owner, 23 Dec 2026).
 */

/**
 * The counter's two routes, and the only two in this file that a signed-out
 * device may call: the cashier at the till has no account on SAHL
 * (owner, 25 Dec 2026).
 */
export const passCheckRouter: Router = Router();

passCheckRouter.get(
  '/public/study-passes/:code',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const code = String(req.params.code ?? '').trim().toUpperCase();
    const pass = await prisma.studySpotPass.findUnique({
      where: { code },
      select: { code: true, percent: true, createdAt: true, seenAt: true, spotId: true, studentId: true },
    });
    if (!pass) {
      /* The counter reads two kinds of code: the study-spot card (SAHL-S-…) and
         the café offer code the student shows after ordering. The page knew
         only the first and called every other code "not one of ours"
         (owner, 25 Dec 2026). */
      const cafe = await prisma.cafeCode.findUnique({
        where: { code },
        select: {
          code: true, status: true, issuedAt: true, expiresAt: true, redeemedAt: true, studentId: true,
          offer: { select: { title: true, titleEn: true, discountType: true, discountValue: true, price: true, originalPrice: true, restaurant: { select: { name: true, nameEn: true } } } },
          student: { select: { fullName: true } },
        },
      });
      if (!cafe) {
        sendData(res, { pass: null, valid: false });
        return;
      }
      const expired = cafe.expiresAt.getTime() <= Date.now();
      sendData(res, {
        valid: true,
        pass: {
          kind: 'CAFE',
          code: cafe.code,
          percent: cafe.offer.discountType === 'PERCENTAGE' ? Number(cafe.offer.discountValue ?? 0) : null,
          discountLabel:
            cafe.offer.discountType === 'PERCENTAGE'
              ? null
              : cafe.offer.price
                ? `${cafe.offer.price.toString()} EGP`
                : null,
          spot: cafe.offer.restaurant ? { name: cafe.offer.restaurant.name, nameEn: cafe.offer.restaurant.nameEn, area: '' } : null,
          title: cafe.offer.title,
          titleEn: cafe.offer.titleEn,
          holder: (cafe.student?.fullName ?? '').split(' ')[0] ?? '',
          issuedAt: cafe.issuedAt.toISOString(),
          usedAt: cafe.redeemedAt ? cafe.redeemedAt.toISOString() : null,
          expired,
          state: cafe.status,
        },
      });
      return;
    }
    const [spot, student] = await Promise.all([
      prisma.studySpot.findUnique({ where: { id: pass.spotId }, select: { name: true, nameEn: true, area: true } }),
      prisma.user.findUnique({ where: { id: pass.studentId }, select: { fullName: true } }),
    ]);
    sendData(res, {
      valid: true,
      pass: {
        kind: 'STUDY',
        code: pass.code,
        percent: pass.percent,
        spot,
        /* The first word of the name only: enough to check the card is the
           holder's, not enough to read anyone's file. */
        holder: (student?.fullName ?? '').split(' ')[0] ?? '',
        issuedAt: pass.createdAt.toISOString(),
        usedAt: pass.seenAt ? pass.seenAt.toISOString() : null,
      },
    });
  }),
);

passCheckRouter.post(
  '/public/study-passes/:code/redeem',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const code = String(req.params.code ?? '').trim().toUpperCase();
    const pass = await prisma.studySpotPass.findUnique({ where: { code }, select: { id: true, seenAt: true, percent: true } });
    if (!pass) {
      sendData(res, { redeemed: false, reason: 'UNKNOWN' });
      return;
    }
    /* The card is spent once. A second scan says when it was spent, and does not
       spend it again — the counter is not the place to argue about it. */
    if (pass.seenAt) {
      sendData(res, { redeemed: false, reason: 'USED', usedAt: pass.seenAt.toISOString() });
      return;
    }
    const updated = await prisma.studySpotPass.update({ where: { id: pass.id }, data: { seenAt: new Date() }, select: { seenAt: true } });
    sendData(res, { redeemed: true, usedAt: updated.seenAt?.toISOString() ?? null, percent: pass.percent });
  }),
);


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
    /* What the coupons took off this month's orders: the shop paid it, so the
       shop reads it, on its own line beside the money (user decision, 24 Dec
       2026). */
    const orderIds = lines.filter((line) => line.kind === 'ORDER').map((line) => line.refId);
    const discounted = orderIds.length
      ? await prisma.order.findMany({ where: { id: { in: orderIds }, discountAmount: { not: null } }, select: { discountAmount: true, couponCode: true } })
      : [];
    const couponDiscount = discounted.reduce((total, row) => total + Number(row.discountAmount ?? 0), 0);
    sendData(res, {
      period: wanted,
      totals: {
        gross: sum('gross').toFixed(2),
        commission: sum('commission').toFixed(2),
        net: sum('net').toFixed(2),
        count: lines.length,
        couponDiscount: couponDiscount.toFixed(2),
        couponOrders: discounted.length,
      },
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
        select: { id: true, reference: true, total: true, subtotal: true, discountAmount: true, couponCode: true, completedAt: true },
      })
    : [];
  const rides = driver
    ? await prisma.rideBooking.findMany({
        where: { trip: { driverProfileId: driver.id }, status: 'COMPLETED', preview: false, updatedAt: { gte: from, lt: to } },
        select: { id: true, reference: true, totalAmount: true, updatedAt: true },
      })
    : [];

  for (const order of orders) {
    /* The shop carries the coupon: it is paid the discounted total, and the
       commission is a share of that. The statement prints the discount on its
       own line so the owner sees where the difference came from instead of
       finding a smaller total with no explanation (user decision, 24 Dec
       2026). */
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

/* ------------------------------------------------- the study-spot pass */

/**
 * The discount card for a study place.
 *
 * There is no booking here on purpose: a study place sells a seat at a counter,
 * not a reservation. The student takes a card with a code, shows it when they
 * sit down and scans it when they pay; the code is the same on every visit, so
 * the counter learns it instead of reading a new one each time (owner, 25 Dec
 * 2026).
 */
const PASS_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function passCode(): string {
  const bytes = randomBytes(8);
  let out = '';
  for (const byte of bytes) out += PASS_ALPHABET[byte % PASS_ALPHABET.length];
  return `SAHL-S-${out}`;
}

serviceRouter.post(
  '/me/study-passes',
  requireAuth,
  requireVerified,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const parsed = z.object({ spotId: z.string().trim().min(1).max(64) }).safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const studentId = req.auth!.userId;

    const spot = await prisma.studySpot.findFirst({
      where: { id: parsed.data.spotId, status: 'PUBLISHED' },
      select: { id: true, name: true, nameEn: true, area: true, priceFrom: true },
    });
    if (!spot) throw HttpError.notFound('That study place is not published.');

    /* The platform's student discount, read from the same setting every page
       reads, so the card and the shelf agree. */
    const setting = await prisma.platformSetting.findFirst({ where: { key: 'student_discount_percent' } });
    const percentRaw = Number(setting?.value ?? 10);
    const percent = Number.isFinite(percentRaw) && percentRaw >= 0 && percentRaw <= 90 ? percentRaw : 10;

    const existing = await prisma.studySpotPass.findUnique({
      where: { spotId_studentId: { spotId: spot.id, studentId } },
    });
    const pass = existing
      ?? (await prisma.studySpotPass.create({ data: { code: passCode(), spotId: spot.id, studentId, percent } }));

    sendData(res, {
      pass: {
        code: pass.code,
        percent: pass.percent,
        createdAt: pass.createdAt.toISOString(),
        spot: {
          id: spot.id,
          name: spot.name,
          nameEn: spot.nameEn,
          area: spot.area,
          price: spot.priceFrom === null ? null : spot.priceFrom.toFixed(2),
        },
      },
      reused: Boolean(existing),
    });
  }),
);

/**
 * The counter's half of the discount card.
 *
 * A student shows a card with a code and a QR; the cashier needs to know two
 * things and nothing else: is this code real, and has it been used already.
 * No student name beyond the first word, no account, no history — the person
 * behind the counter is not reading anyone's file (owner, 25 Dec 2026).
 */
serviceRouter.get(
  '/me/study-passes',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const rows = await prisma.studySpotPass.findMany({
      where: { studentId: req.auth!.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { code: true, percent: true, createdAt: true, spotId: true },
    });
    const spots = rows.length
      ? await prisma.studySpot.findMany({ where: { id: { in: rows.map((row) => row.spotId) } }, select: { id: true, name: true, nameEn: true, area: true } })
      : [];
    const byId = new Map(spots.map((spot) => [spot.id, spot]));
    sendData(res, {
      passes: rows.map((row) => ({
        code: row.code,
        percent: row.percent,
        createdAt: row.createdAt.toISOString(),
        spot: byId.get(row.spotId) ?? null,
      })),
    });
  }),
);

/* ------------------------------------------------------------ the refund */

const refundInput = z.object({
  kind: z.enum(['ORDER', 'RIDE']),
  refId: z.string().trim().min(1).max(64),
  amount: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/),
  method: z.enum(['CASH', 'WALLET', 'BANK']).default('CASH'),
  reason: z.string().trim().min(5).max(600),
});

/* A refund belongs to a verified account: the money goes back to a named
   person, and an unconfirmed address is not one (review, 23 Dec 2026). */
serviceRouter.use('/me/refunds', requireAuth, requireVerified);

serviceRouter.post(
  '/me/refunds',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const parsed = refundInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const userId = req.auth!.userId;
    /* What the transaction was actually worth, and what is already being given
       back: the caller names the transaction, never the ceiling. The amount used
       to be taken from the body with no comparison to the total, so a request
       could ask for more than the order ever cost (review, 23 Dec 2026). */
    const owns = parsed.data.kind === 'ORDER'
      ? await prisma.order.findFirst({ where: { id: parsed.data.refId, studentId: userId }, select: { id: true, total: true } })
      : await prisma.rideBooking.findFirst({ where: { id: parsed.data.refId, studentId: userId }, select: { id: true, totalAmount: true } });
    if (!owns) throw HttpError.notFound('That is not one of your transactions.');
    const total = Number(parsed.data.kind === 'ORDER' ? (owns as { total: unknown }).total : (owns as { totalAmount: unknown }).totalAmount);
    if (!Number.isFinite(total) || total <= 0) {
      throw new HttpError(409, 'CONFLICT', 'That transaction has no amount to give back.');
    }

    /* Only money that was actually taken can come back. A cash-on-delivery
       order that was never marked paid has nothing to refund. */
    const paid = await prisma.payment.findFirst({
      where: parsed.data.kind === 'ORDER' ? { orderId: parsed.data.refId } : { rideBookingId: parsed.data.refId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, amount: true, refundedAmount: true },
    });
    const paidIn = paid && (paid.status === 'PAID' || paid.status === 'PARTIALLY_REFUNDED');
    if (!paidIn) {
      throw new HttpError(409, 'CONFLICT', 'That transaction is not marked paid, so there is nothing to refund yet.');
    }

    const existing = await prisma.refundRequest.findUnique({
      where: { kind_refId: { kind: parsed.data.kind, refId: parsed.data.refId } },
      select: { id: true, status: true, amount: true, reference: true },
    });
    if (existing) {
      throw new HttpError(409, 'CONFLICT', 'A refund for this transaction is already open.', {
        refundId: existing.id,
        reference: existing.reference,
        status: existing.status,
      });
    }
    const alreadyGiven = Number(paid.refundedAmount ?? 0);
    const asked = Number(parsed.data.amount);
    const remaining = Math.round((Number(paid.amount) - alreadyGiven) * 100) / 100;
    if (asked > remaining) {
      throw new HttpError(422, 'VALIDATION_ERROR', `A refund cannot be more than what is left: ${remaining.toFixed(2)} EGP.`);
    }
    if (asked > total) {
      throw new HttpError(422, 'VALIDATION_ERROR', `A refund cannot be more than the transaction: ${total.toFixed(2)} EGP.`);
    }

    const refund = await prisma.refundRequest.create({
      data: {
        reference: `SAHL-R-${randomBytes(5).toString('hex').toUpperCase()}`,
        kind: parsed.data.kind,
        refId: parsed.data.refId,
        studentId: userId,
        amount: asked.toFixed(2),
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

    /* A decision is a step, not a rewrite: a request that was rejected cannot
       become "paid", and money cannot leave twice (review, 23 Dec 2026). */
    const ALLOWED: Record<string, string[]> = {
      REQUESTED: ['APPROVED', 'REJECTED'],
      APPROVED: ['PAID'],
      REJECTED: [],
      PAID: [],
    };
    const allowed = ALLOWED[refund.status] ?? [];
    if (!allowed.includes(parsed.data.decision)) {
      throw new HttpError(409, 'CONFLICT', `A ${refund.status.toLowerCase()} refund cannot move to ${parsed.data.decision.toLowerCase()}.`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.refundRequest.update({
        where: { id: refund.id },
        data: {
          status: parsed.data.decision,
          decisionNote: parsed.data.note ?? null,
          decidedById: req.auth!.userId,
          decidedAt: new Date(),
          paidAt: parsed.data.decision === 'PAID' ? new Date() : refund.paidAt,
        },
      });

      /* Money only moves on PAID, and it leaves a mark on the payment and on
         the provider's statement: a refund the books never saw is a refund
         nobody can reconcile. */
      if (parsed.data.decision === 'PAID') {
        const payment = await tx.payment.findFirst({
          where: refund.kind === 'ORDER' ? { orderId: refund.refId } : { rideBookingId: refund.refId },
          orderBy: { createdAt: 'desc' },
        });
        if (!payment) throw new HttpError(409, 'CONFLICT', 'That transaction has no payment record to refund against.');
        const givenBack = Number(payment.refundedAmount) + Number(refund.amount);
        const whole = givenBack >= Number(payment.amount);
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            refundedAmount: givenBack.toFixed(2),
            status: whole ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
          },
        });
        await tx.paymentStatusEvent.create({
          data: {
            paymentId: payment.id,
            fromStatus: payment.status,
            toStatus: whole ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
            actorId: req.auth!.userId,
            reason: `Refund ${refund.reference}`,
          },
        });

        /* The statement line carries the money the provider keeps: what was
           refunded comes off the top and off the commission with it. */
        const line = await tx.statementLine.findFirst({ where: { kind: refund.kind, refId: refund.refId } });
        if (line) {
          const gross = Math.max(0, Number(line.gross) - Number(refund.amount));
          const commission = Math.round(((gross * COMMISSION_PERCENT) / 100) * 100) / 100;
          await tx.statementLine.update({
            where: { id: line.id },
            data: { gross: gross.toFixed(2), commission: commission.toFixed(2), net: (gross - commission).toFixed(2) },
          });
        }
      }
      return row;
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
          /* A receipt that hides the discount cannot be checked against the
             order: the food, the delivery and the coupon are three lines and
             the total is their sum (review, 23 Dec 2026). */
          subtotal: money(order.subtotal),
          deliveryFee: money(order.deliveryFee),
          discount: money(order.discountAmount),
          couponCode: order.couponCode,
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
