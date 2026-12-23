import { Router } from 'express';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth } from '../../middleware/auth.js';

export const dashboardRouter = Router();

const ACTIVE_BOOKING = ['REQUESTED', 'ACCEPTED'] as const;
const ACTIVE_HOUSING = ['SUBMITTED', 'VIEWED', 'ACCEPTED'] as const;
const ACTIVE_ORDER = ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'] as const;

function money(value: { toString(): string } | null): string | null {
  return value === null ? null : value.toString();
}

/**
 * Everything the signed-in student sees on their own dashboard, read from the
 * rows they own. Nothing is counted that they cannot open: every number here is
 * the length of a list this same account can reach.
 */
dashboardRouter.get(
  '/dashboard',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { studentProfile: true },
    });
    if (!user) throw HttpError.notFound('That account does not exist.');

    const [bookings, housing, orders, notifications, counts] = await Promise.all([
      prisma.rideBooking.findMany({
        /* Only a ride that has not left yet can be the next ride. A booking the
           driver never closed kept a December trip at the top of the page in
           January (review, 22 Dec 2026). An hour of grace covers a ride that is
           leaving now. */
        where: { studentId: userId, status: { in: [...ACTIVE_BOOKING] }, trip: { departAt: { gte: new Date(Date.now() - 900_000) } } },
        orderBy: { trip: { departAt: 'asc' } },
        take: 3,
        include: { trip: { include: { driverProfile: { include: { user: true } } } } },
      }),
      prisma.housingRequest.findMany({
        where: { studentId: userId, status: { in: [...ACTIVE_HOUSING] } },
        orderBy: { createdAt: 'desc' },
        take: 3,
        include: {
          property: { include: { images: { take: 1, orderBy: { position: 'asc' } } } },
          statusEvents: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      }),
      prisma.order.findMany({
        where: { studentId: userId },
        orderBy: { createdAt: 'desc' },
        take: 3,
        include: {
          restaurant: true,
          items: true,
          payments: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      }),
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 4,
      }),
      Promise.all([
        prisma.rideBooking.count({ where: { studentId: userId, status: { in: [...ACTIVE_BOOKING] } } }),
        prisma.housingRequest.count({ where: { studentId: userId, status: { in: [...ACTIVE_HOUSING] } } }),
        prisma.order.count({ where: { studentId: userId, status: { in: [...ACTIVE_ORDER] } } }),
        prisma.notification.count({ where: { userId, readAt: null } }),
        prisma.favorite.count({ where: { userId } }),
      ]),
    ]);

    const [bookingsCount, housingCount, ordersCount, unreadCount, favoritesCount] = counts;

    // What the student has committed in the last thirty days, split by service.
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [spendBookings, spendOrders] = await Promise.all([
      prisma.rideBooking.aggregate({
        where: { studentId: userId, status: { in: ['ACCEPTED', 'COMPLETED'] }, createdAt: { gte: since } },
        _sum: { totalAmount: true },
      }),
      prisma.order.aggregate({
        /* A preview order is an admin trying the journey, not the student's
           money. Counting it here made the dashboard and the reports page show
           two different totals for the same person (review, 23 Dec 2026). */
        where: { studentId: userId, status: { not: 'CANCELLED' }, preview: false, createdAt: { gte: since } },
        _sum: { total: true },
      }),
    ]);
    const spendTotal = Number(spendBookings._sum.totalAmount ?? 0) + Number(spendOrders._sum.total ?? 0);

    sendData(res, {
      account: {
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        memberSince: user.createdAt.toISOString(),
        emailVerified: user.emailVerifiedAt !== null,
        phoneVerified: user.phoneVerifiedAt !== null,
        university: user.studentProfile?.university ?? null,
        faculty: user.studentProfile?.faculty ?? null,
        academicYear: user.studentProfile?.academicYear ?? null,
      },
      counts: {
        bookings: bookingsCount,
        housing: housingCount,
        orders: ordersCount,
        unread: unreadCount,
        favorites: favoritesCount,
      },
      bookings: bookings.map((booking) => ({
        id: booking.id,
        reference: booking.reference,
        origin: booking.trip.originLabel,
        destination: booking.trip.destinationLabel,
        driverName: booking.trip.driverProfile.user.fullName,
        departAt: booking.trip.departAt.toISOString(),
        seats: booking.seats,
        totalAmount: money(booking.totalAmount),
        status: booking.status,
        reason: booking.cancelReason,
      })),
      housing: housing.map((request) => ({
        id: request.id,
        reference: request.reference,
        title: request.property.title,
        area: request.property.area,
        city: request.property.city,
        monthlyRent: money(request.property.monthlyRent),
        imageUrl: request.property.images[0]?.url ?? null,
        status: request.status,
        reason: request.statusEvents[0]?.reason ?? null,
        createdAt: request.createdAt.toISOString(),
      })),
      orders: orders.map((order) => ({
        id: order.id,
        reference: order.reference,
        business: order.restaurant.name,
        total: money(order.total),
        currency: order.currency,
        status: order.status,
        paymentStatus: order.payments[0]?.status ?? null,
        itemCount: order.items.length,
        createdAt: order.createdAt.toISOString(),
      })),
      spend: {
        total: money(spendTotal),
        bookings: money(spendBookings._sum.totalAmount),
        orders: money(spendOrders._sum.total),
      },
      notifications: notifications.map((notification) => ({
        id: notification.id,
        titleAr: notification.titleAr,
        titleEn: notification.titleEn,
        bodyAr: notification.bodyAr,
        bodyEn: notification.bodyEn,
        createdAt: notification.createdAt.toISOString(),
        read: notification.readAt !== null,
      })),
    });
  }),
);
