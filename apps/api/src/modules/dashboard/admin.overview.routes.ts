import { Router } from 'express';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The admin's own page: the verification lane, the numbers behind the five
 * services, and the things that are waiting on a human. Every figure is a
 * count of rows that exist; nothing here is estimated or rounded up.
 */
export const adminOverviewRouter = Router();

adminOverviewRouter.use(requireAuth, requireRole('ADMIN'));

adminOverviewRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();

    const [
      queue,
      verificationStates,
      accounts,
      students,
      drivers,
      owners,
      restaurants,
      activeRestaurants,
      offers,
      pendingOffers,
      trips,
      bookings,
      properties,
      housingRequests,
      orders,
      newOrders,
      openComplaints,
    ] = await Promise.all([
      prisma.verificationRequest.findMany({
        where: { status: { in: ['PENDING_REVIEW', 'UNDER_REVIEW'] } },
        orderBy: { submittedAt: 'asc' },
        take: 12,
        include: {
          user: { select: { id: true, fullName: true, role: true, phone: true } },
          documents: { select: { type: true, status: true } },
        },
      }),
      prisma.verificationRequest.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.user.count(),
      prisma.user.count({ where: { role: 'STUDENT' } }),
      prisma.user.count({ where: { role: 'DRIVER' } }),
      prisma.user.count({ where: { role: 'PROPERTY_OWNER' } }),
      prisma.restaurant.count(),
      prisma.restaurant.count({ where: { isActive: true } }),
      prisma.offer.count(),
      prisma.offer.count({ where: { status: 'PENDING_APPROVAL' } }),
      prisma.rideTrip.count(),
      prisma.rideBooking.count(),
      prisma.property.count(),
      prisma.housingRequest.count(),
      prisma.order.count(),
      prisma.order.count({ where: { status: 'NEW' } }),
      prisma.complaint.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
    ]);

    sendData(res, {
      queue: queue.map((row) => ({
        id: row.id,
        role: row.role,
        status: row.status,
        applicant: row.user.fullName,
        phone: row.user.phone,
        submittedAt: (row.submittedAt ?? row.createdAt).toISOString(),
        documents: row.documents.map((document) => ({ type: document.type, status: document.status })),
      })),
      verification: verificationStates.map((state) => ({
        status: state.status,
        count: state._count._all,
      })),
      totals: {
        accounts,
        students,
        drivers,
        owners,
        restaurants,
        activeRestaurants,
        offers,
        pendingOffers,
        trips,
        bookings,
        properties,
        housingRequests,
        orders,
        newOrders,
        openComplaints,
      },
    });
  }),
);

/**
 * The money, for a period the admin picks. Two figures matter and they are not
 * the same figure: what students spent in the shops (the order value, which the
 * platform never holds) and what the platform earned (the fee a cafe pays for
 * each redeemed code). Nothing is estimated; both come from rows.
 *
 * `?format=csv` returns the same numbers as a file, because a report that
 * cannot leave the screen is not a report.
 */
function parseDay(value: unknown, fallback: Date): Date {
  if (typeof value !== 'string' || value.trim() === '') return fallback;
  const date = new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
  return Number.isNaN(date.getTime()) ? fallback : date;
}

adminOverviewRouter.get(
  '/reports/finance',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();

    const to = parseDay(req.query.to, new Date());
    const from = parseDay(req.query.from, new Date(to.getTime() - 30 * 86_400_000));
    /* The end of the chosen day, so "to today" includes today. */
    const until = new Date(to.getTime() + (String(req.query.to ?? '').length === 10 ? 86_400_000 : 0));
    if (from.getTime() > until.getTime()) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'The start of the period is after its end.');
    }

    const [byStatus, fees, codesIssued, coupons] = await Promise.all([
      prisma.order.groupBy({
        by: ['status'],
        where: { createdAt: { gte: from, lt: until } },
        _count: { _all: true },
        _sum: { total: true },
      }),
      prisma.cafeCode.aggregate({
        where: { status: 'REDEEMED', redeemedAt: { gte: from, lt: until } },
        _count: { _all: true },
        _sum: { feeAmount: true },
      }),
      prisma.cafeCode.count({ where: { issuedAt: { gte: from, lt: until } } }),
      /* How much coupons took off orders in the period. The shop carries the
         discount, so this is a usage figure for the desk, not a platform cost
         (user decision, 24 Dec 2026). */
      prisma.order.aggregate({
        where: { createdAt: { gte: from, lt: until }, status: { not: 'CANCELLED' }, discountAmount: { not: null } },
        _sum: { discountAmount: true },
        _count: { _all: true },
      }),
    ]);

    const cancelled = new Set(['CANCELLED']);
    const statuses = byStatus
      .map((row) => ({
        status: row.status,
        orders: row._count._all,
        value: Number(row._sum.total ?? 0),
        counted: !cancelled.has(row.status),
      }))
      .sort((a, b) => a.status.localeCompare(b.status));
    const counted = statuses.filter((row) => row.counted);
    const orderValue = counted.reduce((sum, row) => sum + row.value, 0);
    const orderCount = counted.reduce((sum, row) => sum + row.orders, 0);
    const platformRevenue = Number(fees._sum.feeAmount ?? 0);

    const report = {
      from: from.toISOString(),
      to: until.toISOString(),
      orders: {
        completed: statuses.filter((row) => row.status === 'COMPLETED').reduce((sum, row) => sum + row.orders, 0),
        cancelled: statuses.filter((row) => !row.counted).reduce((sum, row) => sum + row.orders, 0),
        counted: orderCount,
        value: orderValue.toFixed(2),
        byStatus: statuses.map((row) => ({ ...row, value: row.value.toFixed(2) })),
      },
      platform: {
        currency: 'EGP',
        /* The fee a cafe owes for each redeemed code. The platform collects
           nothing itself — there is no payment provider, and the money moves in
           the shop — so this figure is what should come in, not what did. It is
           an estimate until a real settlement exists, and the report says so. */
        feesOwed: platformRevenue.toFixed(2),
        feesAreEstimate: true,
        redeemedCodes: fees._count._all,
        issuedCodes: codesIssued,
        couponDiscount: Number(coupons._sum.discountAmount ?? 0).toFixed(2),
        couponOrders: coupons._count._all,
      },
    };

    if (req.query.format === 'csv') {
      /* A cell that starts with = + - @ is a formula to a spreadsheet, so it is
         prefixed with a quote: today's cells are numbers and fixed words, and
         the day a name lands in this file it is already safe (review, 22 Dec
         2026). */
      const cellText = (cell: string | number) => {
        const text = String(cell);
        const risky = /^[=+\-@\t\r]/.test(text);
        return `"${(risky ? `'${text}` : text).replace(/"/g, '""')}"`;
      };
      const line = (cells: (string | number)[]) => cells.map(cellText).join(',');
      const rows = [
        line(['section', 'key', 'orders', 'amount']),
        line(['orders', 'all counted', orderCount, orderValue.toFixed(2)]),
        ...statuses.map((row) => line(['orders', row.status, row.orders, row.value.toFixed(2)])),
        line(['platform', 'redeemed codes (fee owed, estimated)', fees._count._all, platformRevenue.toFixed(2)]),
        line(['platform', 'issued codes', codesIssued, '']),
        line(['platform', 'coupon usage (shop-paid)', coupons._count._all, Number(coupons._sum.discountAmount ?? 0).toFixed(2)]),
      ];
      res.setHeader('content-type', 'text/csv; charset=utf-8');
      res.setHeader(
        'content-disposition',
        `attachment; filename="sahl-finance-${from.toISOString().slice(0, 10)}-${until.toISOString().slice(0, 10)}.csv"`,
      );
      /* The byte-order mark keeps Excel from guessing the wrong encoding. */
      res.send(`\uFEFF${rows.join('\n')}\n`);
      return;
    }

    sendData(res, { report });
  }),
);
