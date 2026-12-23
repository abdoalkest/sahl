import { Router } from 'express';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The three lists the admin sidebar offers and the board never had: orders,
 * study spots and businesses. Each tab in the sidebar pointed at a section that
 * rendered nothing at all, so the desk opened "Orders" and got an empty screen
 * (review, 23 Dec 2026).
 *
 * These are read-only lists. A decision on any row lives on the desk that owns
 * it: orders close from the restaurant and driver desks, a business is approved
 * in the verification centre, and a study spot is published by its owner.
 */
export const adminCatalogRouter = Router();

adminCatalogRouter.use(requireAuth, requireRole('ADMIN'));

const money = (value: unknown) => (value === null || value === undefined ? null : String(value));

adminCatalogRouter.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const take = Math.min(Number(req.query.limit ?? 40) || 40, 100);

    const [orders, total, byStatus] = await Promise.all([
      prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        take,
        select: {
          id: true,
          reference: true,
          status: true,
          total: true,
          preview: true,
          createdAt: true,
          fulfillmentType: true,
          student: { select: { fullName: true } },
          restaurant: { select: { name: true, nameEn: true } },
          items: { select: { id: true } },
        },
      }),
      prisma.order.count(),
      prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    sendData(res, {
      total,
      byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
      orders: orders.map((row) => ({
        id: row.id,
        reference: row.reference,
        status: row.status,
        total: money(row.total),
        preview: row.preview,
        createdAt: row.createdAt.toISOString(),
        fulfillment: row.fulfillmentType,
        student: row.student.fullName,
        business: row.restaurant.nameEn ?? row.restaurant.name,
        businessName: row.restaurant.name,
        lines: row.items.length,
      })),
    });
  }),
);

adminCatalogRouter.get(
  '/restaurants',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();

    const [rows, total, active] = await Promise.all([
      prisma.restaurant.findMany({
        orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
        take: 60,
        select: {
          id: true,
          name: true,
          nameEn: true,
          area: true,
          businessType: true,
          verificationStatus: true,
          isActive: true,
          createdAt: true,
          owner: { select: { fullName: true, email: true } },
          _count: { select: { offers: true, orders: true } },
        },
      }),
      prisma.restaurant.count(),
      prisma.restaurant.count({ where: { isActive: true } }),
    ]);

    sendData(res, {
      total,
      active,
      restaurants: rows.map((row) => ({
        id: row.id,
        name: row.name,
        nameEn: row.nameEn,
        area: row.area,
        type: row.businessType,
        verification: row.verificationStatus,
        active: row.isActive,
        createdAt: row.createdAt.toISOString(),
        owner: row.owner.fullName,
        ownerEmail: row.owner.email,
        offers: row._count.offers,
        orders: row._count.orders,
      })),
    });
  }),
);

adminCatalogRouter.get(
  '/study-spots',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();

    const [rows, total] = await Promise.all([
      prisma.studySpot.findMany({
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        take: 60,
        select: {
          id: true,
          name: true,
          nameEn: true,
          area: true,
          category: true,
          status: true,
          priceFrom: true,
          nearUniversity: true,
          createdAt: true,
          owner: { select: { fullName: true } },
          _count: { select: { openingHours: true } },
        },
      }),
      prisma.studySpot.count(),
    ]);

    sendData(res, {
      total,
      studySpots: rows.map((row) => ({
        id: row.id,
        name: row.name,
        nameEn: row.nameEn,
        area: row.area,
        category: row.category,
        status: row.status,
        priceFrom: money(row.priceFrom),
        nearUniversity: row.nearUniversity,
        createdAt: row.createdAt.toISOString(),
        owner: row.owner?.fullName ?? null,
        hours: row._count.openingHours,
      })),
    });
  }),
);
