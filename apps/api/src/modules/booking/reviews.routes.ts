import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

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
  requireRole('STUDENT'),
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

/** Whether the signed-in student has earned a review here yet, and whether he
 *  already wrote one. The page asks before it shows the form, so nobody taps a
 *  button that only ever answers 403. */
reviewsRouter.get(
  '/me/reviews/eligibility',
  requireAuth,
  requireRole('STUDENT'),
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
          select: { id: true, rating: true, comment: true, createdAt: true, author: { select: { fullName: true } } },
        }),
      ]);
      sendData(res, {
        reviews: rows.map((row) => ({
          id: row.id,
          rating: row.rating,
          comment: row.comment,
          author: row.author.fullName,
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
        author: row.author.fullName,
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
        author: row.author.fullName,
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
