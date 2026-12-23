import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * A student's saved list (audit 9). One row per thing, so saving twice is the
 * same as saving once, and the list reads back as the live record it points
 * at: a saved offer that has since ended says so instead of pretending.
 */
export const favoritesRouter = Router();

const targetInput = z.object({
  targetType: z.enum(['PROPERTY', 'TRIP', 'STUDY_SPOT', 'OFFER', 'RESTAURANT']),
  targetId: z.string().trim().min(1).max(40),
});

type Row = {
  id: string;
  targetType: string;
  targetId: string;
  createdAt: Date;
};

/** The live title, place and price for a saved id, or null when it is gone. */
async function describe(prisma: NonNullable<ReturnType<typeof getPrisma>>, rows: Row[]) {
  const ids = (type: string) => rows.filter((row) => row.targetType === type).map((row) => row.targetId);
  const [properties, trips, spots, offers, restaurants] = await Promise.all([
    prisma.property.findMany({
      where: { id: { in: ids('PROPERTY') } },
      select: { id: true, title: true, area: true, monthlyRent: true, status: true, images: { orderBy: { position: 'asc' }, take: 1, select: { url: true } } },
    }),
    prisma.rideTrip.findMany({
      where: { id: { in: ids('TRIP') } },
      select: { id: true, originLabel: true, destinationLabel: true, departAt: true, seatPrice: true, status: true },
    }),
    prisma.studySpot.findMany({
      where: { id: { in: ids('STUDY_SPOT') } },
      select: { id: true, name: true, area: true, priceFrom: true, status: true },
    }),
    prisma.offer.findMany({
      where: { id: { in: ids('OFFER') } },
      select: { id: true, title: true, price: true, status: true, endsAt: true, restaurant: { select: { name: true, area: true } } },
    }),
    prisma.restaurant.findMany({
      where: { id: { in: ids('RESTAURANT') } },
      select: { id: true, name: true, area: true, businessType: true, isActive: true },
    }),
  ]);

  const now = Date.now();
  const find = <T extends { id: string }>(list: T[], id: string) => list.find((row) => row.id === id) ?? null;

  return rows.map((row) => {
    const money = (value: { toString(): string } | null) => (value === null ? null : value.toString());
    if (row.targetType === 'PROPERTY') {
      const item = find(properties, row.targetId);
      return {
        id: row.id,
        targetType: row.targetType,
        targetId: row.targetId,
        title: item?.title ?? null,
        subtitle: item?.area ?? null,
        price: money(item?.monthlyRent ?? null),
        imageUrl: item?.images[0]?.url ?? null,
        available: Boolean(item && item.status === 'AVAILABLE'),
      };
    }
    if (row.targetType === 'TRIP') {
      const item = find(trips, row.targetId);
      return {
        id: row.id,
        targetType: row.targetType,
        targetId: row.targetId,
        title: item ? `${item.originLabel} ← ${item.destinationLabel}` : null,
        subtitle: item ? item.departAt.toISOString() : null,
        price: money(item?.seatPrice ?? null),
        imageUrl: null,
        available: Boolean(item && ['PUBLISHED', 'FULL'].includes(item.status) && item.departAt.getTime() > now),
      };
    }
    if (row.targetType === 'STUDY_SPOT') {
      const item = find(spots, row.targetId);
      return {
        id: row.id,
        targetType: row.targetType,
        targetId: row.targetId,
        title: item?.name ?? null,
        subtitle: item?.area ?? null,
        price: money(item?.priceFrom ?? null),
        imageUrl: null,
        available: Boolean(item && item.status === 'PUBLISHED'),
      };
    }
    if (row.targetType === 'OFFER') {
      const item = find(offers, row.targetId);
      return {
        id: row.id,
        targetType: row.targetType,
        targetId: row.targetId,
        title: item?.title ?? null,
        subtitle: item?.restaurant?.name ?? null,
        price: money(item?.price ?? null),
        imageUrl: null,
        available: Boolean(item && item.status === 'APPROVED' && item.endsAt.getTime() > now),
      };
    }
    const item = find(restaurants, row.targetId);
    return {
      id: row.id,
      targetType: row.targetType,
      targetId: row.targetId,
      title: item?.name ?? null,
      subtitle: item?.area ?? null,
      price: null,
      imageUrl: null,
      available: Boolean(item && item.isActive),
    };
  });
}

favoritesRouter.get(
  '/me/favorites',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const rows = await prisma.favorite.findMany({
      where: { userId: req.auth!.userId },
      orderBy: { createdAt: 'desc' },
      take: 60,
      select: { id: true, targetType: true, targetId: true, createdAt: true },
    });
    sendData(res, { favorites: await describe(prisma, rows) });
  }),
);

favoritesRouter.post(
  '/me/favorites',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const parsed = targetInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const { targetType, targetId } = parsed.data;

    /* Only something that exists can be saved, so the list never fills with
       ids that lead nowhere. */
    const exists = await (async () => {
      if (targetType === 'PROPERTY') return Boolean(await prisma.property.findUnique({ where: { id: targetId }, select: { id: true } }));
      if (targetType === 'TRIP') return Boolean(await prisma.rideTrip.findUnique({ where: { id: targetId }, select: { id: true } }));
      if (targetType === 'STUDY_SPOT') return Boolean(await prisma.studySpot.findUnique({ where: { id: targetId }, select: { id: true } }));
      if (targetType === 'OFFER') return Boolean(await prisma.offer.findUnique({ where: { id: targetId }, select: { id: true } }));
      return Boolean(await prisma.restaurant.findUnique({ where: { id: targetId }, select: { id: true } }));
    })();
    if (!exists) throw HttpError.notFound('That is not something you can save.');

    const row = await prisma.favorite.upsert({
      where: { userId_targetType_targetId: { userId: req.auth!.userId, targetType, targetId } },
      create: { userId: req.auth!.userId, targetType, targetId },
      update: {},
      select: { id: true, targetType: true, targetId: true, createdAt: true },
    });
    sendData(res, { favorite: { id: row.id, targetType: row.targetType, targetId: row.targetId }, saved: true });
  }),
);

favoritesRouter.delete(
  '/me/favorites/:targetType/:targetId',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const targetType = String(req.params.targetType).toUpperCase();
    if (!['PROPERTY', 'TRIP', 'STUDY_SPOT', 'OFFER', 'RESTAURANT'].includes(targetType)) {
      throw HttpError.validation([{ path: ['targetType'], message: 'Unknown kind of thing.' }]);
    }
    const removed = await prisma.favorite.deleteMany({
      where: { userId: req.auth!.userId, targetType: targetType as never, targetId: String(req.params.targetId) },
    });
    sendData(res, { removed: removed.count });
  }),
);
