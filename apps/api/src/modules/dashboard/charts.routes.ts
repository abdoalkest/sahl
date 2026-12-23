import { Router } from 'express';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The numbers behind the charts, read from the same tables the tables read.
 *
 * Two things this file refuses to do: invent a figure that is not a row, and
 * send a day with no orders as a missing point. A quiet day is a zero in the
 * series, so the line shows the gap instead of drawing a straight line over it.
 */

const DAYS = 14;

/** The last fourteen days, oldest first, in the platform's own timezone. */
function lastDays(count: number): string[] {
  const days: string[] = [];
  const now = new Date();
  for (let index = count - 1; index >= 0; index -= 1) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - index));
    days.push(day.toISOString().slice(0, 10));
  }
  return days;
}

function series(rows: Array<{ day: Date; count: bigint | number; total: unknown }>, days: string[]) {
  const byDay = new Map(rows.map((row) => [row.day.toISOString().slice(0, 10), row]));
  return days.map((day) => {
    const row = byDay.get(day);
    return {
      day,
      orders: row ? Number(row.count) : 0,
      revenue: row ? String(row.total ?? 0) : '0',
    };
  });
}

export const adminChartsRouter = Router();
adminChartsRouter.use(requireAuth, requireRole('ADMIN'));

adminChartsRouter.get(
  '/charts',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const days = lastDays(DAYS);
    const since = new Date(`${days[0]}T00:00:00.000Z`);

    const [daily, byStatus, topBusinesses, rides, housing, offers, studySpots] = await Promise.all([
      prisma.$queryRaw<Array<{ day: Date; count: bigint; total: unknown }>>`
        SELECT date_trunc('day', "createdAt") AS day,
               count(*) AS count,
               COALESCE(sum(total), 0) AS total
        FROM orders
        WHERE "createdAt" >= ${since} AND preview = false
        GROUP BY 1
        ORDER BY 1
      `,
      prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.order.groupBy({
        by: ['restaurantId'],
        where: { status: 'COMPLETED', preview: false },
        _sum: { total: true },
        _count: { _all: true },
        orderBy: { _sum: { total: 'desc' } },
        take: 5,
      }),
      prisma.rideBooking.count(),
      prisma.housingRequest.count(),
      prisma.offer.count(),
      prisma.studySpot.count(),
    ]);

    const names = await prisma.restaurant.findMany({
      where: { id: { in: topBusinesses.map((row) => row.restaurantId) } },
      select: { id: true, name: true, nameEn: true, area: true },
    });
    const nameById = new Map(names.map((row) => [row.id, row]));

    sendData(res, {
      days: DAYS,
      series: series(daily, days),
      statuses: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      topBusinesses: topBusinesses.map((row) => ({
        id: row.restaurantId,
        name: nameById.get(row.restaurantId)?.name ?? '—',
        nameEn: nameById.get(row.restaurantId)?.nameEn ?? null,
        /* Two branches of one shop have the same name and different money: the
           area is what tells them apart (review, 23 Dec 2026). */
        area: nameById.get(row.restaurantId)?.area ?? null,
        orders: row._count._all,
        revenue: String(row._sum.total ?? 0),
      })),
      services: [
        { key: 'transport', count: rides },
        { key: 'housing', count: housing },
        { key: 'offers', count: offers },
        { key: 'study-spots', count: studySpots },
      ],
    });
  }),
);

export const restaurantChartsRouter = Router();
restaurantChartsRouter.use(requireAuth, requireRole('RESTAURANT_OWNER'));

restaurantChartsRouter.get(
  '/charts',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const days = lastDays(DAYS);
    const since = new Date(`${days[0]}T00:00:00.000Z`);

    const daily = await prisma.$queryRaw<Array<{ day: Date; count: bigint; total: unknown }>>`
      SELECT date_trunc('day', o."createdAt") AS day,
             count(*) AS count,
             COALESCE(sum(o.total), 0) AS total
      FROM orders o
      JOIN restaurants r ON r.id = o."restaurantId"
      WHERE r."ownerId" = ${userId} AND o."createdAt" >= ${since} AND o.preview = false
      GROUP BY 1
      ORDER BY 1
    `;

    const items = await prisma.orderItem.groupBy({
      by: ['offerId'],
      where: { order: { restaurant: { ownerId: userId }, status: 'COMPLETED', preview: false } },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 5,
    });
    const offers = await prisma.offer.findMany({
      where: { id: { in: items.map((row) => row.offerId) } },
      select: { id: true, title: true, titleEn: true },
    });
    const titleById = new Map(offers.map((row) => [row.id, row]));

    sendData(res, {
      days: DAYS,
      series: series(daily, days),
      topItems: items.map((row) => ({
        id: row.offerId,
        title: titleById.get(row.offerId)?.title ?? '—',
        titleEn: titleById.get(row.offerId)?.titleEn ?? null,
        quantity: Number(row._sum.quantity ?? 0),
      })),
    });
  }),
);
