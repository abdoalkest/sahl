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
