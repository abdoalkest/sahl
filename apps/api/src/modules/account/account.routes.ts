import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth } from '../../middleware/auth.js';

/**
 * What a person is owed on their own account (audit 12.3): a copy of everything
 * the platform holds about them, and a way to close the account. Closing hides
 * them from the public side at once, keeps the financial record a shop or a
 * driver needs, and never claims a deletion it did not do.
 */
export const accountRouter = Router();
accountRouter.use(requireAuth);

const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null);
const amount = (value: { toString(): string } | null | undefined) => (value === null || value === undefined ? null : value.toString());

accountRouter.get(
  '/data-export',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { studentProfile: true, driverProfile: true, propertyOwnerProfile: true },
    });
    if (!user) throw HttpError.notFound('That account does not exist.');

    const [rideBookings, orders, reservations, housingRequests, reviews, favorites, cafeCodes, complaints, notifications, sessions, properties, restaurants, trips] =
      await Promise.all([
        prisma.rideBooking.findMany({ where: { studentId: userId }, include: { trip: true }, orderBy: { createdAt: 'desc' } }),
        prisma.order.findMany({ where: { studentId: userId }, include: { restaurant: { select: { name: true } }, items: true }, orderBy: { createdAt: 'desc' } }),
        prisma.reservation.findMany({ where: { studentId: userId }, include: { restaurant: { select: { name: true } } }, orderBy: { createdAt: 'desc' } }),
        prisma.housingRequest.findMany({ where: { studentId: userId }, include: { property: { select: { title: true } } }, orderBy: { createdAt: 'desc' } }),
        prisma.review.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' } }),
        prisma.favorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
        prisma.cafeCode.findMany({ where: { studentId: userId }, orderBy: { createdAt: 'desc' } }),
        prisma.complaint.findMany({ where: { reporterId: userId }, orderBy: { createdAt: 'desc' } }),
        prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 200 }),
        prisma.userSession.findMany({ where: { userId }, select: { createdAt: true, expiresAt: true, revokedAt: true, ipAddress: true } }),
        prisma.property.findMany({ where: { ownerProfile: { userId } }, select: { id: true, title: true, status: true, monthlyRent: true, createdAt: true } }),
        prisma.restaurant.findMany({ where: { ownerId: userId }, select: { id: true, name: true, isActive: true, verificationStatus: true, createdAt: true } }),
        prisma.rideTrip.findMany({ where: { driverProfile: { userId } }, select: { id: true, originLabel: true, destinationLabel: true, departAt: true, status: true } }),
      ]);

    res.setHeader('content-disposition', `attachment; filename="sahl-data-${userId}.json"`);
    res.setHeader('cache-control', 'no-store');
    sendData(res, {
      exportedAt: new Date().toISOString(),
      note: 'This is everything SAHL holds about this account. Verification documents are listed by type and status only; their files are not included.',
      account: {
        id: user.id,
        fullName: user.fullName,
        fullNameEn: user.fullNameEn,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
        createdAt: iso(user.createdAt),
        emailVerifiedAt: iso(user.emailVerifiedAt),
        phoneVerifiedAt: iso(user.phoneVerifiedAt),
        studentProfile: user.studentProfile,
        driverProfile: user.driverProfile ? { city: user.driverProfile.city, createdAt: iso(user.driverProfile.createdAt) } : null,
        propertyOwnerProfile: user.propertyOwnerProfile ? { city: user.propertyOwnerProfile.city, createdAt: iso(user.propertyOwnerProfile.createdAt) } : null,
      },
      rides: rideBookings.map((row) => ({
        reference: row.reference, status: row.status, seats: row.seats, total: amount(row.totalAmount),
        createdAt: iso(row.createdAt),
        trip: row.trip ? { from: row.trip.originLabel, to: row.trip.destinationLabel, departsAt: iso(row.trip.departAt), status: row.trip.status } : null,
      })),
      orders: orders.map((row) => ({
        reference: row.reference, status: row.status, total: amount(row.total), createdAt: iso(row.createdAt),
        place: row.restaurant?.name ?? null,
        items: row.items.map((item) => ({ title: item.titleSnapshot, quantity: item.quantity, unitPrice: amount(item.unitPrice) })),
      })),
      reservations: reservations.map((row) => ({
        reference: row.reference, status: row.status, partySize: row.partySize, startsAt: iso(row.startsAt),
        place: row.restaurant?.name ?? null, createdAt: iso(row.createdAt),
      })),
      housingRequests: housingRequests.map((row) => ({
        reference: row.reference, status: row.status, createdAt: iso(row.createdAt), unit: row.property?.title ?? null,
      })),
      reviews: reviews.map((row) => ({ id: row.id, rating: row.rating, comment: row.comment, status: row.status, createdAt: iso(row.createdAt) })),
      favorites: favorites.map((row) => ({ targetType: row.targetType, targetId: row.targetId, createdAt: iso(row.createdAt) })),
      cafeCodes: cafeCodes.map((row) => ({ code: row.code, status: row.status, createdAt: iso(row.createdAt) })),
      complaints: complaints.map((row) => ({ reference: row.reference, category: row.category, status: row.status, description: row.description, createdAt: iso(row.createdAt) })),
      notifications: notifications.map((row) => ({ title: row.titleAr, body: row.bodyAr, readAt: iso(row.readAt), createdAt: iso(row.createdAt) })),
      sessions: sessions.map((row) => ({ createdAt: iso(row.createdAt), expiresAt: iso(row.expiresAt), revokedAt: iso(row.revokedAt), ipAddress: row.ipAddress })),
      listings: {
        properties: properties.map((row) => ({ id: row.id, title: row.title, status: row.status, monthlyRent: amount(row.monthlyRent), createdAt: iso(row.createdAt) })),
        restaurants: restaurants.map((row) => ({ id: row.id, name: row.name, isActive: row.isActive, verificationStatus: row.verificationStatus, createdAt: iso(row.createdAt) })),
        trips: trips.map((row) => ({ id: row.id, from: row.originLabel, to: row.destinationLabel, departsAt: iso(row.departAt), status: row.status })),
      },
    });
  }),
);

const deleteInput = z.object({ confirm: z.literal('DELETE') }).strict();

accountRouter.post(
  '/delete',
  asyncHandler(async (req, res) => {
    const parsed = deleteInput.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'Type DELETE to confirm closing the account.', { field: 'confirm' });
    }
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, status: true, deletedAt: true, role: true } });
    if (!user) throw HttpError.notFound('That account does not exist.');
    if (user.deletedAt) {
      sendData(res, { account: { status: 'DEACTIVATED', closedAt: iso(user.deletedAt), alreadyClosed: true } });
      return;
    }

    const closedAt = new Date();
    const kept = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { status: 'DEACTIVATED', deletedAt: closedAt },
      });
      /* Every session ends now: closing the account cannot leave a way back in. */
      await tx.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: closedAt } });
      /* The public side stops showing the person: their reviews, their listings
         and their rides leave the catalogue, while the rows stay for the record. */
      const reviews = await tx.review.updateMany({ where: { authorId: userId, status: 'PUBLISHED' }, data: { status: 'HIDDEN' } });
      const restaurants = await tx.restaurant.updateMany({ where: { ownerId: userId }, data: { isActive: false } });
      const properties = await tx.property.updateMany({
        where: { ownerProfile: { userId }, status: 'AVAILABLE' },
        data: { status: 'UNAVAILABLE' },
      });
      const trips = await tx.rideTrip.updateMany({
        where: { driverProfile: { userId }, status: 'PUBLISHED' },
        data: { status: 'CANCELLED' },
      });
      /* What a shop, a driver or the tax record needs is kept: the bookings and
         orders this account made stay, with the account they belong to. */
      const orders = await tx.order.count({ where: { studentId: userId } });
      const reservations = await tx.reservation.count({ where: { studentId: userId } });
      const rideBookings = await tx.rideBooking.count({ where: { studentId: userId } });
      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'ACCOUNT_CLOSED',
          entityType: 'USER',
          entityId: userId,
          after: { role: user.role, reviewsHidden: reviews.count, restaurantsClosed: restaurants.count, propertiesHidden: properties.count, tripsCancelled: trips.count },
        },
      });
      return { reviewsHidden: reviews.count, restaurantsClosed: restaurants.count, propertiesHidden: properties.count, tripsCancelled: trips.count, orders, reservations, rideBookings };
    });

    sendData(res, {
      account: {
        status: 'DEACTIVATED',
        closedAt: closedAt.toISOString(),
        signedOut: true,
        hidden: { reviews: kept.reviewsHidden, listings: kept.restaurantsClosed + kept.propertiesHidden, rides: kept.tripsCancelled },
        kept: { orders: kept.orders, reservations: kept.reservations, rideBookings: kept.rideBookings },
        note: 'The account is closed and signed out. Bookings and orders stay as a financial record, without your profile being shown anywhere.',
      },
    });
  }),
);
