import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth } from '../../middleware/auth.js';

/**
 * The student's own ledger: every booking, order and code they ever made, as
 * rows rather than a number.
 *
 * The figures on the dashboard and the lists here come from the same queries:
 * a card that says nine opens nine rows (owner, 23 Dec 2026). Every query is
 * scoped to the signed-in account; no id in a request can widen it.
 */

export const meLedgerRouter: Router = Router();
meLedgerRouter.use(requireAuth);

const money = (value: unknown) => (value === null || value === undefined ? null : String(value));

/** Statuses where the student can still call it off. */
const ORDER_CANCELLABLE = new Set(['NEW', 'ACCEPTED', 'PREPARING']);
const RIDE_CANCELLABLE = new Set(['REQUESTED', 'ACCEPTED']);
const HOUSING_CANCELLABLE = new Set(['SUBMITTED', 'VIEWED']);
/** Statuses that are over: only these can be hidden. */
const ORDER_ENDED = new Set(['COMPLETED', 'CANCELLED']);
const RIDE_ENDED = new Set(['COMPLETED', 'REJECTED', 'CANCELLED_BY_STUDENT', 'CANCELLED_BY_DRIVER', 'NO_SHOW']);
const HOUSING_ENDED = new Set(['DECLINED', 'WITHDRAWN', 'COMPLETED']);

const query = z.object({
  status: z.string().trim().max(32).optional(),
  q: z.string().trim().max(80).optional(),
  sort: z.enum(['new', 'old']).optional(),
  hidden: z.enum(['0', '1']).optional(),
});

const reason = z.object({ reason: z.string().trim().max(300).optional() });

function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw HttpError.validation(parsed.error.issues);
  return parsed.data;
}

const studentOnly = (role: string) => {
  if (role !== 'STUDENT') throw new HttpError(403, 'FORBIDDEN', 'This ledger belongs to a student account.');
};

/* ------------------------------------------------------------- bookings */

meLedgerRouter.get(
  '/me/bookings',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const userId = req.auth!.userId;
    const input = parse(query, req.query);

    const [rides, homes] = await Promise.all([
      prisma.rideBooking.findMany({
        where: { studentId: userId, preview: false },
        select: {
          id: true, reference: true, status: true, seats: true, totalAmount: true, createdAt: true,
          hiddenByStudentAt: true, cancelReason: true,
          trip: { select: { originLabel: true, destinationLabel: true, departAt: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.housingRequest.findMany({
        where: { studentId: userId, preview: false },
        select: {
          id: true, reference: true, status: true, createdAt: true, kind: true, viewingAt: true,
          property: { select: { id: true, title: true, area: true, monthlyRent: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    type Row = {
      id: string; reference: string; kind: 'RIDE' | 'HOUSING'; title: string; place: string;
      date: string; amount: string | null; currency: string; status: string;
      canCancel: boolean; canHide: boolean; hidden: boolean; to: string; meta?: string;
    };

    const all: Row[] = [
      ...rides.map((ride): Row => ({
        id: ride.id,
        reference: ride.reference,
        kind: 'RIDE',
        title: `${ride.trip.originLabel} ← ${ride.trip.destinationLabel}`,
        place: ride.trip.destinationLabel,
        date: ride.trip.departAt.toISOString(),
        amount: money(ride.totalAmount),
        currency: 'EGP',
        status: ride.status,
        canCancel: RIDE_CANCELLABLE.has(ride.status),
        canHide: RIDE_ENDED.has(ride.status),
        hidden: ride.hiddenByStudentAt !== null,
        to: '/transport',
        meta: `${ride.seats}`,
      })),
      ...homes.map((home): Row => ({
        id: home.id,
        reference: home.reference,
        kind: 'HOUSING',
        title: home.property.title,
        place: home.property.area,
        date: home.createdAt.toISOString(),
        amount: money(home.property.monthlyRent),
        currency: 'EGP',
        status: home.status,
        canCancel: HOUSING_CANCELLABLE.has(home.status),
        canHide: HOUSING_ENDED.has(home.status),
        hidden: false,
        to: `/housing/${home.property.id}`,
        meta: home.kind,
      })),
    ];

    const matches = (row: Row) => {
      if ((input.hidden ?? '0') === '1' ? !row.hidden : row.hidden) return false;
      if (input.q && !`${row.title} ${row.place} ${row.reference}`.toLowerCase().includes(input.q.toLowerCase())) return false;
      return true;
    };
    const visible = all.filter(matches);
    const counts: Record<string, number> = {};
    for (const row of visible) counts[row.status] = (counts[row.status] ?? 0) + 1;
    const rows = visible
      .filter((row) => (input.status ? row.status === input.status : true))
      .sort((a, b) => (input.sort === 'old' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));

    sendData(res, { counts, total: visible.length, rows });
  }),
);

/* --------------------------------------------------------------- orders */

meLedgerRouter.get(
  '/me/orders',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const userId = req.auth!.userId;
    const input = parse(query, req.query);

    const orders = await prisma.order.findMany({
      where: { studentId: userId, preview: false },
      select: {
        id: true, reference: true, status: true, total: true, createdAt: true, hiddenByStudentAt: true,
        items: { select: { quantity: true } },
        restaurant: { select: { id: true, name: true, slug: true, area: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const rows = orders.map((order) => ({
      id: order.id,
      reference: order.reference,
      kind: 'ORDER' as const,
      title: order.restaurant.name,
      place: order.restaurant.area,
      date: order.createdAt.toISOString(),
      amount: money(order.total),
      currency: 'EGP',
      status: order.status,
      items: order.items.reduce((sum, item) => sum + item.quantity, 0),
      canCancel: ORDER_CANCELLABLE.has(order.status),
      canHide: ORDER_ENDED.has(order.status),
      hidden: order.hiddenByStudentAt !== null,
      to: `/cafes/${order.restaurant.slug}`,
    }));

    const matches = (row: (typeof rows)[number]) => {
      if ((input.hidden ?? '0') === '1' ? !row.hidden : row.hidden) return false;
      if (input.q && !`${row.title} ${row.place} ${row.reference}`.toLowerCase().includes(input.q.toLowerCase())) return false;
      return true;
    };
    const visible = rows.filter(matches);
    const counts: Record<string, number> = {};
    for (const row of visible) counts[row.status] = (counts[row.status] ?? 0) + 1;
    const out = visible
      .filter((row) => (input.status ? row.status === input.status : true))
      .sort((a, b) => (input.sort === 'old' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));

    sendData(res, { counts, total: visible.length, rows: out });
  }),
);

/* ------------------------------------------------------------- requests */

/**
 * One page for everything a student asked a place or a driver for: rides,
 * housing requests and food orders, newest first. The three lists stay
 * separate screens with their own filters; this one answers "what did I ask
 * for" without knowing which service it was (owner, 23 Dec 2026).
 */
meLedgerRouter.get(
  '/me/requests',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const userId = req.auth!.userId;
    const input = parse(query, req.query);

    const [rides, homes, orders] = await Promise.all([
      prisma.rideBooking.findMany({
        where: { studentId: userId, preview: false },
        select: {
          id: true, reference: true, status: true, seats: true, totalAmount: true, createdAt: true,
          hiddenByStudentAt: true,
          trip: { select: { originLabel: true, destinationLabel: true, departAt: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.housingRequest.findMany({
        where: { studentId: userId, preview: false },
        select: {
          id: true, reference: true, status: true, createdAt: true, kind: true,
          property: { select: { id: true, title: true, area: true, monthlyRent: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.order.findMany({
        where: { studentId: userId, preview: false },
        select: {
          id: true, reference: true, status: true, total: true, createdAt: true, hiddenByStudentAt: true,
          items: { select: { quantity: true } },
          restaurant: { select: { name: true, slug: true, area: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const rows = [
      ...rides.map((ride) => ({
        id: ride.id,
        reference: ride.reference,
        kind: 'RIDE',
        title: `${ride.trip.originLabel} ← ${ride.trip.destinationLabel}`,
        place: ride.trip.destinationLabel,
        date: ride.trip.departAt.toISOString(),
        amount: money(ride.totalAmount),
        currency: 'EGP',
        status: ride.status,
        meta: `${ride.seats}`,
        canCancel: RIDE_CANCELLABLE.has(ride.status),
        canHide: RIDE_ENDED.has(ride.status),
        hidden: ride.hiddenByStudentAt !== null,
        to: '/transport',
      })),
      ...homes.map((home) => ({
        id: home.id,
        reference: home.reference,
        kind: 'HOUSING',
        title: home.property.title,
        place: home.property.area,
        date: home.createdAt.toISOString(),
        amount: money(home.property.monthlyRent),
        currency: 'EGP',
        status: home.status,
        meta: home.kind,
        canCancel: HOUSING_CANCELLABLE.has(home.status),
        canHide: HOUSING_ENDED.has(home.status),
        hidden: false,
        to: `/housing/${home.property.id}`,
      })),
      ...orders.map((order) => ({
        id: order.id,
        reference: order.reference,
        kind: 'ORDER',
        title: order.restaurant.name,
        place: order.restaurant.area,
        date: order.createdAt.toISOString(),
        amount: money(order.total),
        currency: 'EGP',
        status: order.status,
        items: order.items.reduce((sum, item) => sum + item.quantity, 0),
        canCancel: ORDER_CANCELLABLE.has(order.status),
        canHide: ORDER_ENDED.has(order.status),
        hidden: order.hiddenByStudentAt !== null,
        to: `/cafes/${order.restaurant.slug}`,
      })),
    ];

    const matches = (row: (typeof rows)[number]) => {
      if ((input.hidden ?? '0') === '1' ? !row.hidden : row.hidden) return false;
      if (input.q && !`${row.title} ${row.place} ${row.reference}`.toLowerCase().includes(input.q.toLowerCase())) return false;
      return true;
    };
    const visible = rows.filter(matches);
    const counts: Record<string, number> = {};
    for (const row of visible) counts[row.status] = (counts[row.status] ?? 0) + 1;
    const out = visible
      .filter((row) => (input.status ? row.status === input.status : true))
      .sort((a, b) => (input.sort === 'old' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));

    sendData(res, { counts, total: visible.length, rows: out });
  }),
);

/* ------------------------------------------------------------ discounts */

meLedgerRouter.get(
  '/me/discounts',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const userId = req.auth!.userId;
    const input = parse(query, req.query);

    const codes = await prisma.cafeCode.findMany({
      where: { studentId: userId },
      select: {
        id: true, code: true, status: true, issuedAt: true, redeemedAt: true, expiresAt: true,
        feeAmount: true,
        offer: { select: { title: true, price: true, discountType: true, discountValue: true, restaurant: { select: { name: true, slug: true, area: true } } } },
      },
      orderBy: { issuedAt: 'desc' },
    });

    const rows = codes.map((code) => {
      const price = Number(code.offer.price ?? 0);
      const value = Number(code.offer.discountValue ?? 0);
      const saved = code.offer.discountType === 'PERCENTAGE' ? (price * value) / 100 : code.offer.discountType === 'FIXED_AMOUNT' ? value : 0;
      return {
        id: code.id,
        code: code.code,
        title: code.offer.title,
        place: code.offer.restaurant?.name ?? '—',
        placeArea: code.offer.restaurant?.area ?? '',
        to: code.offer.restaurant ? `/cafes/${code.offer.restaurant.slug}` : '/cafes',
        date: (code.redeemedAt ?? code.issuedAt).toISOString(),
        saved: saved > 0 ? saved.toFixed(2) : null,
        currency: 'EGP',
        status: code.redeemedAt ? 'USED' : code.expiresAt.getTime() < Date.now() ? 'EXPIRED' : code.status,
        canCancel: false,
        canHide: false,
        hidden: false,
      };
    });

    const matches = (row: (typeof rows)[number]) =>
      !input.q || `${row.code} ${row.title} ${row.place}`.toLowerCase().includes(input.q.toLowerCase());
    const visible = rows.filter(matches);
    const counts: Record<string, number> = {};
    for (const row of visible) counts[row.status] = (counts[row.status] ?? 0) + 1;
    const out = visible
      .filter((row) => (input.status ? row.status === input.status : true))
      .sort((a, b) => (input.sort === 'old' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));

    sendData(res, { counts, total: visible.length, rows: out });
  }),
);

/* --------------------------------------------------------------- places */

meLedgerRouter.get(
  '/me/places',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const userId = req.auth!.userId;

    const [orders, rides, homes] = await Promise.all([
      prisma.order.findMany({ where: { studentId: userId, preview: false }, select: { restaurant: { select: { name: true, slug: true } } } }),
      prisma.rideBooking.findMany({
        where: { studentId: userId, preview: false },
        select: { trip: { select: { destinationLabel: true } } },
      }),
      prisma.housingRequest.findMany({
        where: { studentId: userId, preview: false },
        select: { property: { select: { title: true, area: true, id: true } } },
      }),
    ]);

    const tally = new Map<string, { label: string; count: number; to: string; kind: string }>();
    const bump = (label: string, to: string, kind: string) => {
      const current = tally.get(label);
      if (current) current.count += 1;
      else tally.set(label, { label, count: 1, to, kind });
    };
    for (const order of orders) bump(order.restaurant.name, `/cafes/${order.restaurant.slug}`, 'ORDER');
    for (const ride of rides) bump(ride.trip.destinationLabel, '/transport', 'RIDE');
    for (const home of homes) bump(home.property.title, `/housing/${home.property.id}`, 'HOUSING');

    const places = [...tally.values()].sort((a, b) => b.count - a.count);
    sendData(res, { total: places.length, places });
  }),
);

/* -------------------------------------------------------------- actions */

meLedgerRouter.post(
  '/me/orders/:id/cancel',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const input = parse(reason, req.body ?? {});
    const order = await prisma.order.findFirst({ where: { id: String(req.params.id), studentId: req.auth!.userId, preview: false } });
    if (!order) throw HttpError.notFound('No such order.');
    if (!ORDER_CANCELLABLE.has(order.status)) throw new HttpError(409, 'CONFLICT', 'This order has already moved past the point where it can be cancelled.');
    const at = new Date();
    await prisma.$transaction([
      prisma.order.update({
        where: { id: order.id },
        data: { status: 'CANCELLED', cancelledAt: at },
      }),
      prisma.orderStatusEvent.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: 'CANCELLED',
          actorId: req.auth!.userId,
          reason: input.reason ?? null,
        },
      }),
    ]);
    sendData(res, { id: order.id, status: 'CANCELLED' });
  }),
);

meLedgerRouter.post(
  '/me/orders/:id/hide',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const order = await prisma.order.findFirst({ where: { id: String(req.params.id), studentId: req.auth!.userId, preview: false } });
    if (!order) throw HttpError.notFound('No such order.');
    if (!ORDER_ENDED.has(order.status)) throw new HttpError(409, 'CONFLICT', 'Only a finished order can be hidden.');
    await prisma.order.update({ where: { id: order.id }, data: { hiddenByStudentAt: new Date() } });
    sendData(res, { id: order.id, hidden: true });
  }),
);

meLedgerRouter.post(
  '/me/bookings/:id/cancel',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const input = parse(reason, req.body ?? {});
    const userId = req.auth!.userId;

    const ride = await prisma.rideBooking.findFirst({ where: { id: String(req.params.id), studentId: userId, preview: false } });
    if (ride) {
      if (!RIDE_CANCELLABLE.has(ride.status)) throw new HttpError(409, 'CONFLICT', 'This booking can no longer be cancelled.');
      await prisma.rideBooking.update({
        where: { id: ride.id },
        data: { status: 'CANCELLED_BY_STUDENT', cancelReason: input.reason ?? null, decidedAt: new Date() },
      });
      sendData(res, { id: ride.id, status: 'CANCELLED_BY_STUDENT' });
      return;
    }
    const home = await prisma.housingRequest.findFirst({ where: { id: String(req.params.id), studentId: userId, preview: false } });
    if (home) {
      if (!HOUSING_CANCELLABLE.has(home.status)) throw new HttpError(409, 'CONFLICT', 'This request can no longer be withdrawn.');
      await prisma.housingRequest.update({ where: { id: home.id }, data: { status: 'WITHDRAWN', decidedAt: new Date() } });
      sendData(res, { id: home.id, status: 'WITHDRAWN' });
      return;
    }
    throw HttpError.notFound('No such booking.');
  }),
);

meLedgerRouter.post(
  '/me/bookings/:id/hide',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const ride = await prisma.rideBooking.findFirst({ where: { id: String(req.params.id), studentId: req.auth!.userId, preview: false } });
    if (!ride) throw HttpError.notFound('Only a ride booking can be hidden from this list.');
    if (!RIDE_ENDED.has(ride.status)) throw new HttpError(409, 'CONFLICT', 'Only a finished booking can be hidden.');
    await prisma.rideBooking.update({ where: { id: ride.id }, data: { hiddenByStudentAt: new Date() } });
    sendData(res, { id: ride.id, hidden: true });
  }),
);

/* ------------------------------------------------------- one order, open */

/** The seven stages a student watches, in order, with the words they read. */
const ORDER_STAGES = ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'ARRIVED', 'COMPLETED'] as const;

meLedgerRouter.get(
  '/me/orders/:id',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    studentOnly(req.auth!.role);
    const order = await prisma.order.findFirst({
      where: { id: String(req.params.id), studentId: req.auth!.userId, preview: false },
      include: {
        items: { select: { id: true, quantity: true, unitPrice: true, titleSnapshot: true } },
        statusEvents: { orderBy: { createdAt: 'asc' }, select: { toStatus: true, createdAt: true, reason: true } },
        restaurant: { select: { name: true, area: true, slug: true } },
      },
    });
    if (!order) throw HttpError.notFound('No such order.');

    /* The time of a stage is the first event that reached it; a stage nobody
       reached has no time and is drawn grey. */
    const reached = new Map<string, string>();
    for (const event of order.statusEvents) {
      if (!reached.has(event.toStatus)) reached.set(event.toStatus, event.createdAt.toISOString());
    }
    /* A stage the order has already passed is done, whether or not an event row
       was written for it: a timeline that shows "not yet" behind the current
       step reads as a broken page (owner, 23 Dec 2026). */
    const currentIndex = ORDER_STAGES.indexOf(order.status as (typeof ORDER_STAGES)[number]);
    const stages = ORDER_STAGES.map((stage, index) => ({
      stage,
      at: reached.get(stage) ?? null,
      done: reached.has(stage) || (currentIndex >= 0 && index <= currentIndex),
      current: order.status === stage,
    }));

    sendData(res, {
      id: order.id,
      reference: order.reference,
      status: order.status,
      placedAt: order.createdAt.toISOString(),
      total: money(order.total),
      currency: order.currency,
      note: order.note,
      place: order.restaurant.name,
      area: order.restaurant.area,
      to: `/cafes/${order.restaurant.slug}`,
      items: order.items.map((item) => ({
        id: item.id,
        name: item.titleSnapshot,
        quantity: item.quantity,
        price: money(item.unitPrice),
      })),
      canCancel: ORDER_CANCELLABLE.has(order.status),
      stages,
      cancelled: order.status === 'CANCELLED',
    });
  }),
);
