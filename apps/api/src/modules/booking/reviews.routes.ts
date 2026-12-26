import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { publicName } from '../../lib/privacy.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { notifyUser } from '../../lib/notify.js';
import type { PrismaClient } from '@prisma/client';

/** The one way a body is read here: zod first, a 422 with the field after. */
function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw HttpError.validation(parsed.error.issues);
  return parsed.data;
}

/**
 * Reviews (audit 9). A review is earned, not given: the student has to have
 * finished something with that place or that driver, and the record they
 * finished is written on the review so nobody can review what they never did.
 * One review per person per target, and an admin can hide one that breaks the
 * rules without deleting it.
 */
export const reviewsRouter = Router();

const writeInput = z.object({
  targetType: z.enum(['TRIP', 'PROPERTY', 'STUDY_SPOT', 'OFFER', 'RESTAURANT']),
  targetId: z.string().trim().min(1).max(40),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(600).optional(),
});

type Prisma = NonNullable<ReturnType<typeof getPrisma>>;

/**
 * The finished record that earns the review, or null. A ride is finished when
 * the booking is completed; an offer when the order is completed; a flat when
 * the housing request is completed.
 */
async function completedRecord(
  prisma: Prisma,
  studentId: string,
  targetType: string,
  targetId: string,
): Promise<{ sourceType: string; sourceId: string } | null> {
  if (targetType === 'TRIP') {
    const booking = await prisma.rideBooking.findFirst({
      where: { studentId, status: 'COMPLETED', tripId: targetId },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (booking) return { sourceType: 'RIDE_BOOKING', sourceId: booking.id };
  }
  if (targetType === 'OFFER' || targetType === 'RESTAURANT') {
    const order = await prisma.order.findFirst({
      where: { studentId, status: 'COMPLETED', ...(targetType === 'OFFER' ? { items: { some: { offerId: targetId } } } : { restaurantId: targetId }) },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (order) return { sourceType: 'ORDER', sourceId: order.id };
  }
  if (targetType === 'PROPERTY') {
    const request = await prisma.housingRequest.findFirst({
      where: { studentId, propertyId: targetId, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (request) return { sourceType: 'HOUSING_REQUEST', sourceId: request.id };
  }
  return null;
}

async function targetExists(prisma: Prisma, targetType: string, targetId: string): Promise<boolean> {
  if (targetType === 'TRIP') return Boolean(await prisma.rideTrip.findUnique({ where: { id: targetId }, select: { id: true } }));
  if (targetType === 'PROPERTY') return Boolean(await prisma.property.findUnique({ where: { id: targetId }, select: { id: true } }));
  if (targetType === 'STUDY_SPOT') return Boolean(await prisma.studySpot.findUnique({ where: { id: targetId }, select: { id: true } }));
  if (targetType === 'OFFER') return Boolean(await prisma.offer.findUnique({ where: { id: targetId }, select: { id: true } }));
  return Boolean(await prisma.restaurant.findUnique({ where: { id: targetId }, select: { id: true } }));
}

reviewsRouter.post(
  '/me/reviews',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const parsed = writeInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;
    const { targetType, targetId, rating, comment } = parsed.data;

    if (!(await targetExists(prisma, targetType, targetId))) {
      throw HttpError.notFound('That is not something you can review.');
    }
    const record = await completedRecord(prisma, studentId, targetType, targetId);
    if (!record) {
      throw new HttpError(403, 'FORBIDDEN', 'A review comes after a finished booking, order or stay.', {
        targetType,
      });
    }
    const already = await prisma.review.findUnique({
      where: { authorId_targetType_targetId: { authorId: studentId, targetType, targetId } },
      select: { id: true },
    });
    if (already) {
      throw new HttpError(409, 'CONFLICT', 'You already reviewed this one.', { reviewId: already.id });
    }

    const review = await prisma.review.create({
      data: {
        authorId: studentId,
        targetType,
        targetId,
        rating,
        comment: comment && comment.length > 0 ? comment : null,
        sourceType: record.sourceType,
        sourceId: record.sourceId,
      },
      select: { id: true, targetType: true, targetId: true, rating: true, comment: true, status: true, createdAt: true },
    });
    sendData(res, { review: { ...review, createdAt: review.createdAt.toISOString() } }, 201);
  }),
);

/**
 * What the student still owes a review for, and what they already wrote.
 *
 * The rule was "a review comes after a finished booking" and there was no page
 * to write one on, so the rule had nothing to guard (owner, 25 Dec 2026).
 */
reviewsRouter.get(
  '/me/reviews',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;
    const written = await prisma.review.findMany({
      where: { authorId: studentId },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, targetType: true, targetId: true, rating: true, comment: true, status: true, createdAt: true },
    });
    const done = new Set(written.map((row) => `${row.targetType}:${row.targetId}`));

    const [rides, orders, stays] = await Promise.all([
      prisma.rideBooking.findMany({
        where: { studentId, status: 'COMPLETED' },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { tripId: true, trip: { select: { originLabel: true, destinationLabel: true } } },
      }),
      prisma.order.findMany({
        where: { studentId, status: 'COMPLETED' },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { restaurantId: true, restaurant: { select: { name: true } } },
      }),
      prisma.housingRequest.findMany({
        where: { studentId, status: 'COMPLETED' },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { propertyId: true, property: { select: { title: true } } },
      }),
    ]);

    const waiting = [
      ...rides
        .filter((row) => !done.has(`TRIP:${row.tripId}`))
        .map((row) => ({ targetType: 'TRIP', targetId: row.tripId, label: `${row.trip.originLabel} ← ${row.trip.destinationLabel}` })),
      ...orders
        .filter((row) => !done.has(`RESTAURANT:${row.restaurantId}`))
        .map((row) => ({ targetType: 'RESTAURANT', targetId: row.restaurantId, label: row.restaurant.name })),
      ...stays
        .filter((row) => !done.has(`PROPERTY:${row.propertyId}`))
        .map((row) => ({ targetType: 'PROPERTY', targetId: row.propertyId, label: row.property.title })),
    ].slice(0, 10);

    sendData(res, {
      waiting,
      written: written.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    });
  }),
);

/** Whether the signed-in student has earned a review here yet, and whether he
 *  already wrote one. The page asks before it shows the form, so nobody taps a
 *  button that only ever answers 403. */
reviewsRouter.get(
  '/me/reviews/eligibility',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const targetType = String(req.query.targetType ?? '').toUpperCase();
    const targetId = String(req.query.targetId ?? '');
    if (!['TRIP', 'PROPERTY', 'STUDY_SPOT', 'OFFER', 'RESTAURANT'].includes(targetType) || targetId.length === 0) {
      throw HttpError.validation([{ path: ['targetType'], message: 'Say what you are reading reviews for.' }]);
    }
    const studentId = req.auth!.userId;
    const record = await completedRecord(prisma, studentId, targetType, targetId);
    const already = await prisma.review.findUnique({
      where: { authorId_targetType_targetId: { authorId: studentId, targetType: targetType as never, targetId } },
      select: { id: true, rating: true },
    });
    sendData(res, {
      canReview: record !== null && already === null,
      alreadyReviewed: already !== null,
      rating: already?.rating ?? null,
    });
  }),
);

/** What the public reads: published reviews and the average beside them. */
export const publicReviewsRouter = Router();

publicReviewsRouter.get(
  '/reviews',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const targetType = String(req.query.targetType ?? '').toUpperCase();
    const targetId = String(req.query.targetId ?? '');
    if (!['TRIP', 'PROPERTY', 'STUDY_SPOT', 'OFFER', 'RESTAURANT', 'DRIVER'].includes(targetType) || targetId.length === 0) {
      throw HttpError.validation([{ path: ['targetType'], message: 'Say what you are reading reviews for.' }]);
    }
    /*
     * A driver's page reads the reviews of every trip he drove, because the
     * student rides with the driver, not with one departure. The reviews still
     * belong to the trips they were written on, so the gate that earned them
     * is unchanged.
     */
    if (targetType === 'DRIVER') {
      const trips = await prisma.rideTrip.findMany({
        where: { driverProfileId: targetId },
        select: { id: true },
        take: 500,
      });
      const tripIds = trips.map((trip) => trip.id);
      /* The number beside the driver is his whole record, so it is counted over
         every published review, not over the page of twenty the screen shows. */
      const [aggregate, rows] = await Promise.all([
        prisma.review.aggregate({
          where: { targetType: 'TRIP', targetId: { in: tripIds }, status: 'PUBLISHED' },
          _avg: { rating: true },
          _count: true,
        }),
        prisma.review.findMany({
          where: { targetType: 'TRIP', targetId: { in: tripIds }, status: 'PUBLISHED' },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { id: true, rating: true, comment: true, reply: true, repliedAt: true, createdAt: true, author: { select: { fullName: true } } },
        }),
      ]);
      sendData(res, {
        reviews: rows.map((row) => ({
          id: row.id,
          rating: row.rating,
          comment: row.comment,
          author: publicName(row.author.fullName),
          createdAt: row.createdAt.toISOString(),
        })),
        average: aggregate._avg.rating === null ? null : Number(aggregate._avg.rating.toFixed(2)),
        count: aggregate._count,
      });
      return;
    }
    /* The same rule as the driver page: the number is the whole record, so the
       average and the count are aggregates over every published review while the
       list shows the newest twenty. */
    const [aggregate, rows] = await Promise.all([
      prisma.review.aggregate({
        where: { targetType: targetType as never, targetId, status: 'PUBLISHED' },
        _avg: { rating: true },
        _count: true,
      }),
      prisma.review.findMany({
        where: { targetType: targetType as never, targetId, status: 'PUBLISHED' },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, rating: true, comment: true, createdAt: true, author: { select: { fullName: true } } },
      }),
    ]);
    sendData(res, {
      reviews: rows.map((row) => ({
        id: row.id,
        rating: row.rating,
        comment: row.comment,
        author: publicName(row.author.fullName),
        createdAt: row.createdAt.toISOString(),
      })),
      average: aggregate._avg.rating === null ? null : Number(aggregate._avg.rating.toFixed(2)),
      count: aggregate._count,
    });
  }),
);

/** The admin desk: everything written, and the one action that hides it. */
export const adminReviewsRouter = Router();
adminReviewsRouter.use(requireAuth, requireRole('ADMIN'));

adminReviewsRouter.get(
  '/reviews',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const status = String(req.query.status ?? 'ALL').toUpperCase();
    const rows = await prisma.review.findMany({
      where: status === 'ALL' ? {} : { status: status as never },
      orderBy: { createdAt: 'desc' },
      take: 60,
      select: { id: true, targetType: true, targetId: true, rating: true, comment: true, status: true, createdAt: true, author: { select: { fullName: true } } },
    });
    sendData(res, {
      reviews: rows.map((row) => ({
        id: row.id,
        targetType: row.targetType,
        targetId: row.targetId,
        rating: row.rating,
        comment: row.comment,
        status: row.status,
        author: publicName(row.author.fullName),
        createdAt: row.createdAt.toISOString(),
      })),
    });
  }),
);

adminReviewsRouter.post(
  '/reviews/:reviewId/status',
  asyncHandler(async (req, res) => {
    const parsed = z.object({ status: z.enum(['PUBLISHED', 'HIDDEN']) }).safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const review = await prisma.review.findUnique({ where: { id: String(req.params.reviewId) }, select: { id: true, status: true } });
    if (!review) throw HttpError.notFound('That review does not exist.');
    const updated = await prisma.$transaction(async (tx) => {
      const moved = await tx.review.updateMany({
        where: { id: review.id, status: review.status },
        data: { status: parsed.data.status },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That review moved a moment ago.');
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'REVIEW_STATUS_CHANGED',
          entityType: 'Review',
          entityId: review.id,
          before: { status: review.status },
          after: { status: parsed.data.status },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return tx.review.findUniqueOrThrow({ where: { id: review.id }, select: { id: true, status: true } });
    });
    sendData(res, { review: updated });
  }),
);

/**
 * The owner's side of a review: read what people said, answer once.
 *
 * A review is written about a listing or a shop, so the right to answer it is
 * the right to own that listing: the target is looked up and its owner compared
 * with the session, and nothing else in the review is editable (owner, 23 Dec
 * 2026).
 */
export const providerReviewsRouter = Router();

async function ownedReview(reviewId: string, userId: string) {
  const prisma = getPrisma();
  if (!prisma) throw HttpError.databaseNotConfigured();
  const review = await prisma.review.findUnique({
    where: { id: reviewId },
    include: { author: { select: { fullName: true } } },
  });
  if (!review) throw HttpError.notFound('That review does not exist.');
  const owned =
    review.targetType === 'PROPERTY'
      ? await prisma.property.findFirst({ where: { id: review.targetId, ownerProfile: { userId } }, select: { id: true } })
      : review.targetType === 'RESTAURANT'
        ? await prisma.restaurant.findFirst({ where: { id: review.targetId, ownerId: userId }, select: { id: true } })
        : review.targetType === 'OFFER'
          ? await prisma.offer.findFirst({ where: { id: review.targetId, restaurant: { ownerId: userId } }, select: { id: true } })
          : null;
  if (!owned) throw new HttpError(403, 'FORBIDDEN', 'That review is not about one of your places.');
  return review;
}

providerReviewsRouter.get(
  '/provider/reviews',
  requireAuth,
  requireRole('RESTAURANT_OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const [shops, properties] = await Promise.all([
      prisma.restaurant.findMany({ where: { ownerId: userId }, select: { id: true, name: true } }),
      prisma.property.findMany({ where: { ownerProfile: { userId } }, select: { id: true, title: true } }),
    ]);
    const targets = [
      ...shops.map((row) => ({ type: 'RESTAURANT' as const, id: row.id, name: row.name })),
      ...properties.map((row) => ({ type: 'PROPERTY' as const, id: row.id, name: row.title })),
    ];
    const rows = targets.length === 0 ? [] : await prisma.review.findMany({
      where: { status: 'PUBLISHED', OR: targets.map((target) => ({ targetType: target.type, targetId: target.id })) },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: { author: { select: { fullName: true } } },
    });
    const nameOf = new Map(targets.map((target) => [`${target.type}:${target.id}`, target.name]));
    sendData(res, {
      reviews: rows.map((row) => ({
        id: row.id,
        target: nameOf.get(`${row.targetType}:${row.targetId}`) ?? null,
        rating: row.rating,
        comment: row.comment,
        reply: row.reply,
        repliedAt: row.repliedAt?.toISOString() ?? null,
        author: publicName(row.author.fullName),
        createdAt: row.createdAt.toISOString(),
      })),
      unanswered: rows.filter((row) => !row.reply).length,
    });
  }),
);

providerReviewsRouter.post(
  '/provider/reviews/:id/reply',
  requireAuth,
  requireRole('RESTAURANT_OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const parsed = parse(z.object({ body: z.string().trim().min(2).max(600) }), req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const review = await ownedReview(String(req.params.id), req.auth!.userId);
    const updated = await prisma.review.update({
      where: { id: review.id },
      data: { reply: parsed.body, repliedAt: new Date() },
    });
    /* The student hears the answer where he wrote the review. */
    await notifyUser(
      prisma as unknown as PrismaClient,
      review.authorId,
      'SYSTEM',
      ['صاحب المكان رد على مراجعتك', `الرد: ${parsed.body.slice(0, 120)}`],
      ['The owner answered your review', `Reply: ${parsed.body.slice(0, 120)}`],
      { reviewId: review.id },
    );
    sendData(res, { review: { id: updated.id, reply: updated.reply, repliedAt: updated.repliedAt?.toISOString() ?? null } });
  }),
);
