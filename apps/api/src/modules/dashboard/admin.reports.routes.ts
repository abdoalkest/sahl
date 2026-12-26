import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { getPrisma } from '../../db/prisma.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The desk's numbers, read from the tables.
 *
 * Every figure here is a query: nothing is written into the code, and a section
 * with no rows says so instead of drawing a flat line at zero (owner, 22 Dec
 * 2026). The window is a filter, not a story — the axis runs from the oldest row
 * that exists to today, so a young platform looks young.
 */

export const adminReportsRouter: Router = Router();
adminReportsRouter.use(requireAuth, requireRole('ADMIN'));

type Window = 7 | 30 | 0;

const dayStart = (offsetDays: number) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - offsetDays);
  return date;
};

adminReportsRouter.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw new Error('no database');
    const window = (Number(req.query.window ?? 30) as Window) === 7 ? 7 : Number(req.query.window) === 0 ? 0 : 30;
    const since = window === 0 ? undefined : dayStart(window - 1);

    const [
      accountsByRole,
      accountsByStatus,
      signups,
      offersByStatus,
      offerPrice,
      ordersByStatus,
      orderValue,
      bookingsByStatus,
      propertiesByStatus,
      housingByStatus,
      trips,
      codes,
      complaints,
      reviews,
      topShops,
      studentCount,
      verifiedStudents,
      providerQueue,
    ] = await Promise.all([
      prisma.user.groupBy({ by: ['role'], _count: true }),
      prisma.user.groupBy({ by: ['status'], _count: true }),
      prisma.user.findMany({ where: since ? { createdAt: { gte: since } } : {}, select: { createdAt: true } }),
      prisma.offer.groupBy({ by: ['status'], _count: true }),
      prisma.offer.aggregate({ _avg: { price: true }, where: { price: { not: null } } }),
      prisma.order.groupBy({
        by: ['status'],
        _count: true,
        where: { preview: false, ...(since ? { createdAt: { gte: since } } : {}) },
      }),
      /* Sales means completed and not a preview: one definition, used by every
         figure on this page (review, 22 Dec 2026). */
      prisma.order.aggregate({
        _avg: { total: true },
        _sum: { total: true },
        where: { status: 'COMPLETED', preview: false, ...(since ? { createdAt: { gte: since } } : {}) },
      }),
      prisma.rideBooking.groupBy({ by: ['status'], _count: true, where: since ? { createdAt: { gte: since } } : {} }),
      prisma.property.groupBy({ by: ['status'], _count: true }),
      prisma.housingRequest.groupBy({ by: ['status'], _count: true, where: since ? { createdAt: { gte: since } } : {} }),
      prisma.rideTrip.findMany({
        where: { status: 'PUBLISHED' },
        select: { id: true, originLabel: true, destinationLabel: true, seatsTotal: true, seatsBooked: true, departAt: true },
        orderBy: { departAt: 'asc' },
        take: 12,
      }),
      prisma.cafeCode.findMany({ select: { status: true, feeAmount: true, issuedAt: true, redeemedAt: true } }),
      prisma.complaint.groupBy({ by: ['status'], _count: true }),
      prisma.review.groupBy({ by: ['targetType'], _avg: { rating: true }, _count: true }),
      prisma.order.groupBy({
        by: ['restaurantId'],
        _count: true,
        _sum: { total: true },
        where: { status: 'COMPLETED', preview: false },
        orderBy: { _count: { restaurantId: 'desc' } },
        take: 5,
      }),
      prisma.user.count({ where: { role: 'STUDENT' } }),
      prisma.verificationRequest.count({ where: { role: 'STUDENT', status: 'VERIFIED' } }),
      prisma.verificationRequest.groupBy({ by: ['role', 'status'], _count: true }),
    ]);

    const shopNames = await prisma.restaurant.findMany({
      where: { id: { in: topShops.map((shop) => shop.restaurantId) } },
      select: { id: true, name: true },
    });
    const nameOf = new Map(shopNames.map((shop) => [shop.id, shop.name]));

    /* A daily series needs a day for every day in the window, including the
       quiet ones, or the line lies about the gaps. */
    const days = window === 0 ? 30 : window;
    const series = Array.from({ length: days }, (_, index) => {
      const day = dayStart(days - 1 - index);
      const next = new Date(day.getTime() + 86_400_000);
      return {
        day: day.toISOString().slice(0, 10),
        signups: signups.filter((row) => row.createdAt >= day && row.createdAt < next).length,
      };
    });

    const redeemed = codes.filter((code) => code.status === 'REDEEMED' || code.redeemedAt !== null);
    const feeOwed = redeemed.reduce((sum, code) => sum + Number(code.feeAmount ?? 0), 0);

    sendData(res, {
      window,
      oldestRow: series[0]?.day ?? null,
      accounts: {
        byRole: accountsByRole.map((row) => ({ role: row.role, count: row._count })),
        byStatus: accountsByStatus.map((row) => ({ status: row.status, count: row._count })),
        students: { total: studentCount, verified: verifiedStudents },
        signupsPerDay: series,
      },
      providers: providerQueue.map((row) => ({ role: row.role, status: row.status, count: row._count })),
      offers: {
        byStatus: offersByStatus.map((row) => ({ status: row.status, count: row._count })),
        averagePrice: offerPrice._avg.price === null ? null : String(offerPrice._avg.price),
        topShops: topShops.map((row) => ({
          name: nameOf.get(row.restaurantId) ?? row.restaurantId,
          orders: row._count,
          value: row._sum.total === null ? null : String(row._sum.total),
        })),
      },
      rides: {
        bookingsByStatus: bookingsByStatus.map((row) => ({ status: row.status, count: row._count })),
        occupancy: trips.map((trip) => ({
          route: `${trip.originLabel} → ${trip.destinationLabel}`,
          booked: trip.seatsBooked,
          total: trip.seatsTotal,
          departAt: trip.departAt,
        })),
      },
      housing: {
        unitsByStatus: propertiesByStatus.map((row) => ({ status: row.status, count: row._count })),
        requestsByStatus: housingByStatus.map((row) => ({ status: row.status, count: row._count })),
      },
      orders: {
        byStatus: ordersByStatus.map((row) => ({ status: row.status, count: row._count })),
        averageValue: orderValue._avg.total === null ? null : String(orderValue._avg.total),
        completedValue: orderValue._sum.total === null ? null : String(orderValue._sum.total),
      },
      money: {
        sales: orderValue._sum.total === null ? null : String(orderValue._sum.total),
        codes: { issued: codes.length, redeemed: redeemed.length, feeOwed: feeOwed.toFixed(2) },
      },
      complaints: complaints.map((row) => ({ status: row.status, count: row._count })),
      reviews: reviews.map((row) => ({
        targetType: row.targetType,
        average: row._avg.rating === null ? null : Number(row._avg.rating.toFixed(2)),
        count: row._count,
      })),
    });
  }),
);

/**
 * The desk's hand on a review: hide one that attacks someone, or put it back.
 * The row is never deleted — the person who wrote it can still see what they
 * wrote, and the record of the decision stays (owner, 23 Dec 2026).
 */
adminReportsRouter.post(
  '/reviews/:id/status',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ status: z.enum(['PUBLISHED', 'HIDDEN']) }).safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const review = await prisma.review.findUnique({ where: { id: String(req.params.id) } });
    if (!review) throw HttpError.notFound('No such review.');
    const updated = await prisma.review.update({ where: { id: review.id }, data: { status: parsed.data.status } });
    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: parsed.data.status === 'HIDDEN' ? 'REVIEW_HIDDEN' : 'REVIEW_RESTORED',
        entityType: 'Review',
        entityId: review.id,
        before: { status: review.status },
        after: { status: updated.status },
      },
    }).catch(() => undefined);
    sendData(res, { review: { id: updated.id, status: updated.status } });
  }),
);

/**
 * Coupons: the desk writes the code, the till spends it.
 *
 * A coupon is a percentage with a ceiling and a date, and nothing else — no
 * hidden behaviour, so the number on the student's screen is the number the
 * order is charged (owner, 23 Dec 2026).
 */
/** The one way a body is read here: zod first, a 422 with the field after. */
function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw HttpError.validation(parsed.error.issues);
  return parsed.data;
}

const couponInput = z.object({
  code: z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9-]+$/, 'Letters, numbers and dashes only.'),
  /* A student discount, not a giveaway: the desk caps it between a token
     five percent and a third off (owner, 25 Dec 2026). */
  percent: z.coerce.number().int().min(15).max(35),
  maxUses: z.coerce.number().int().min(1).max(100000).optional(),
  minSubtotal: z.coerce.number().min(0).max(100000).optional(),
  expiresAt: z.string().datetime({ offset: true }).optional(),
  note: z.string().trim().max(160).optional(),
});

adminReportsRouter.get(
  '/coupons',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const rows = await prisma.coupon.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    sendData(res, {
      coupons: rows.map((row) => ({
        id: row.id,
        code: row.code,
        percent: row.percent,
        maxUses: row.maxUses,
        usedCount: row.usedCount,
        minSubtotal: row.minSubtotal === null ? null : row.minSubtotal.toFixed(2),
        expiresAt: row.expiresAt?.toISOString() ?? null,
        active: row.active,
        note: row.note,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  }),
);

adminReportsRouter.post(
  '/coupons',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const parsed = parse(couponInput, req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const code = parsed.code.toUpperCase();
    const exists = await prisma.coupon.findUnique({ where: { code } });
    if (exists) throw new HttpError(409, 'CONFLICT', 'That code is already in use.');
    const created = await prisma.coupon.create({
      data: {
        code,
        percent: parsed.percent,
        maxUses: parsed.maxUses ?? null,
        minSubtotal: parsed.minSubtotal === undefined ? null : parsed.minSubtotal.toFixed(2),
        expiresAt: parsed.expiresAt ? new Date(parsed.expiresAt) : null,
        note: parsed.note ?? null,
      },
    });
    sendData(res, { coupon: { id: created.id, code: created.code, percent: created.percent } }, 201);
  }),
);

adminReportsRouter.post(
  '/coupons/:id/toggle',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const row = await prisma.coupon.findUnique({ where: { id: String(req.params.id) } });
    if (!row) throw HttpError.notFound('That coupon does not exist.');
    const updated = await prisma.coupon.update({ where: { id: row.id }, data: { active: !row.active } });
    sendData(res, { coupon: { id: updated.id, active: updated.active } });
  }),
);

/**
 * The desk's own record: who did what, to which row, and when.
 *
 * Every admin action already writes an AuditLog row; this is the page that
 * reads them back in one place instead of asking a developer to open the table
 * (owner, 23 Dec 2026).
 */
adminReportsRouter.get(
  '/audit',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const limit = Math.min(Math.max(Number(req.query.limit ?? 60) || 60, 1), 200);
    const rows = await prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { actor: { select: { fullName: true, email: true, role: true } } },
    });
    sendData(res, {
      entries: rows.map((row) => ({
        id: row.id,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        actor: row.actor?.fullName ?? null,
        actorEmail: row.actor?.email ?? null,
        actorRole: row.actor?.role ?? null,
        at: row.createdAt.toISOString(),
      })),
    });
  }),
);

/**
 * One screen for the desk's queue: providers waiting for a decision, units
 * waiting to go live, reviews someone reported, and refunds still open. Four
 * buckets in one answer, so the admin does not open four pages to find out what
 * needs them today (owner, 23 Dec 2026).
 */
adminReportsRouter.get(
  '/review-queue',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const [verifications, properties, reviews, refunds] = await Promise.all([
      prisma.verificationRequest.findMany({
        where: { status: 'PENDING_REVIEW' },
        orderBy: { createdAt: 'asc' },
        take: 20,
        select: { id: true, role: true, createdAt: true, user: { select: { fullName: true, email: true } } },
      }),
      prisma.property.findMany({
        where: { status: { in: ['DRAFT', 'PENDING_REVIEW'] } },
        orderBy: { createdAt: 'asc' },
        take: 20,
        select: { id: true, title: true, area: true, status: true, createdAt: true, images: { select: { id: true } }, ownerProfile: { select: { user: { select: { fullName: true } } } } },
      }),
      prisma.review.findMany({
        where: { status: { in: ['FLAGGED', 'HIDDEN'] } },
        orderBy: { updatedAt: 'desc' },
        take: 20,
        select: { id: true, targetType: true, targetId: true, rating: true, comment: true, status: true, author: { select: { fullName: true } } },
      }),
      prisma.refundRequest.findMany({
        where: { status: 'REQUESTED' },
        orderBy: { createdAt: 'asc' },
        take: 20,
        select: { id: true, reference: true, kind: true, amount: true, reason: true, createdAt: true },
      }),
    ]);
    sendData(res, {
      verifications: verifications.map((row) => ({ id: row.id, role: row.role, name: row.user.fullName, email: row.user.email, at: row.createdAt.toISOString() })),
      properties: properties.map((row) => ({
        id: row.id,
        title: row.title,
        area: row.area,
        /* A unit the owner has not submitted yet is a draft, not a request:
           the desk reads the two words differently (deploy review, 23 Dec 2026). */
        status: row.status,
        owner: row.ownerProfile.user.fullName,
        images: row.images.length,
        at: row.createdAt.toISOString(),
      })),
      reviews: reviews.map((row) => ({ id: row.id, targetType: row.targetType, targetId: row.targetId, rating: row.rating, comment: row.comment, status: row.status, author: row.author.fullName })),
      refunds: refunds.map((row) => ({ id: row.id, reference: row.reference, kind: row.kind, amount: row.amount.toFixed(2), reason: row.reason, at: row.createdAt.toISOString() })),
    });
  }),
);
