import { Router } from 'express';
import type { OrderStatus } from '@prisma/client';
import type { PrismaClient, RideBookingStatus } from '@prisma/client';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { currentRequest, REQUIRED_DOCUMENTS } from '../verification/verification.service.js';
import { assertTransition, requiresReason } from '../../lib/lifecycle.js';
import { notifyUser } from '../../lib/notify.js';

/**
 * The shop a provider screen is about: the one the request names if it names one
 * and the caller owns it, otherwise the caller's first shop. An owner with two
 * shops was locked to whichever row `createdAt asc` returned.
 */
async function shopFor(userId: string, requested: unknown) {
  const prisma = getPrisma();
  if (!prisma) throw HttpError.databaseNotConfigured();
  const named = typeof requested === 'string' && requested.trim().length > 0 ? requested.trim() : null;
  if (named) {
    const shop = await prisma.restaurant.findFirst({ where: { id: named, ownerId: userId } });
    if (!shop) throw HttpError.notFound('That shop does not exist.');
    return shop;
  }
  return prisma.restaurant.findFirst({ where: { ownerId: userId }, orderBy: { createdAt: 'asc' } });
}

/**
 * The driver's own page: the requests waiting on them, the rides they are
 * running, and the one action that moves a request on. The decision is made
 * here, in the API, and it leaves a status event behind every time.
 */
export const providerDashboardRouter = Router();

function money(value: { toString(): string } | null): string | null {
  return value === null ? null : value.toString();
}

providerDashboardRouter.get(
  '/dashboard',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const profile = await prisma.driverProfile.findUnique({
      where: { userId },
      include: { vehicles: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw HttpError.notFound('That account does not exist.');

    const verification = await currentRequest(userId, 'DRIVER');
    const tripWhere = profile ? { driverProfileId: profile.id } : { driverProfileId: '__none__' };

    const [requests, accepted, rides, waiting, upcoming, acceptedSeats, earnings] = await Promise.all([
      prisma.rideBooking.findMany({
        where: { status: 'REQUESTED', trip: tripWhere },
        orderBy: { createdAt: 'desc' },
        take: 4,
        include: { trip: true, student: true },
      }),
      prisma.rideBooking.findMany({
        where: { status: 'ACCEPTED', trip: tripWhere },
        orderBy: { trip: { departAt: 'asc' } },
        take: 4,
        include: { trip: true, student: true },
      }),
      /* A ride that already left is not «قادمة»: the list used to show the last
         four trips whatever their date, so a driver read 22 December as
         upcoming on 25 December (owner, 25 Dec 2026). */
      prisma.rideTrip.findMany({
        where: { ...tripWhere, status: { in: ['PUBLISHED', 'FULL'] }, departAt: { gt: new Date() } },
        orderBy: { departAt: 'asc' },
        /* Every ride that is still ahead, not the first four: a ride with a
           booking on it was hidden behind the cut while the counter said five
           (owner, 25 Dec 2026). */
        take: 50,
      }),
      prisma.rideBooking.count({ where: { status: 'REQUESTED', trip: tripWhere } }),
      prisma.rideTrip.count({ where: { ...tripWhere, status: { in: ['PUBLISHED', 'FULL'] }, departAt: { gt: new Date() } } }),
      prisma.rideBooking.aggregate({
        where: { status: { in: ['ACCEPTED', 'COMPLETED'] }, trip: tripWhere },
        _sum: { seats: true },
      }),
      prisma.rideBooking.aggregate({
        where: { status: { in: ['ACCEPTED', 'COMPLETED'] }, trip: tripWhere },
        _sum: { totalAmount: true },
      }),
    ]);

    sendData(res, {
      driver: {
        fullName: user.fullName,
        phone: user.phone,
        /* The badge and the verification page are one fact. A request marked
           verified with a required paper still missing read «موثّق» on the desk
           while the page said «١/٣» (owner, 25 Dec 2026). */
        verificationStatus: (() => {
          const state = verification?.status ?? 'NOT_SUBMITTED';
          if (state !== 'VERIFIED') return state;
          const needed = REQUIRED_DOCUMENTS.DRIVER ?? [];
          const accepted = new Set(
            (verification?.documents ?? []).filter((doc) => doc.status === 'ACCEPTED').map((doc) => doc.type),
          );
          return needed.every((type) => accepted.has(type)) ? state : 'ADDITIONAL_DOCUMENTS_REQUIRED';
        })(),
        vehicle: profile?.vehicles[0]
          ? {
              make: profile.vehicles[0].make,
              model: profile.vehicles[0].model,
              plateNumber: profile.vehicles[0].plateNumber,
              seats: profile.vehicles[0].seats,
              status: profile.vehicles[0].status,
            }
          : null,
      },
      counts: {
        waiting,
        upcoming,
        seats: acceptedSeats._sum.seats ?? 0,
        earnings: money(earnings._sum.totalAmount),
      },
      requests: requests.map((booking) => ({
        id: booking.id,
        reference: booking.reference,
        student: booking.student.fullName,
        origin: booking.trip.originLabel,
        destination: booking.trip.destinationLabel,
        departAt: booking.trip.departAt.toISOString(),
        seats: booking.seats,
        totalAmount: money(booking.totalAmount),
        note: booking.note,
        createdAt: booking.createdAt.toISOString(),
      })),
      accepted: accepted.map((booking) => ({
        id: booking.id,
        reference: booking.reference,
        student: booking.student.fullName,
        phone: booking.student.phone,
        origin: booking.trip.originLabel,
        destination: booking.trip.destinationLabel,
        departAt: booking.trip.departAt.toISOString(),
        seats: booking.seats,
        totalAmount: money(booking.totalAmount),
      })),
      rides: rides.map((trip) => ({
        id: trip.id,
        origin: trip.originLabel,
        destination: trip.destinationLabel,
        departAt: trip.departAt.toISOString(),
        seatsBooked: trip.seatsBooked,
        seatsTotal: trip.seatsTotal,
        seatPrice: money(trip.seatPrice),
        status: trip.status,
      })),
    });
  }),
);

const decisionInput = z.object({
  decision: z.enum(['ACCEPT', 'REJECT', 'COMPLETE', 'NO_SHOW', 'CANCEL']),
  reason: z.string().trim().max(400).optional(),
});

const RIDE_DECISION: Record<string, string> = {
  ACCEPT: 'ACCEPTED',
  REJECT: 'REJECTED',
  COMPLETE: 'COMPLETED',
  NO_SHOW: 'NO_SHOW',
  CANCEL: 'CANCELLED_BY_DRIVER',
};

const RIDE_WORDS: Record<string, { ar: [string, string]; en: [string, string] }> = {
  ACCEPTED: {
    ar: ['السواق قبل حجزك', 'حجزك على رحلة اتقبل. قابل السواق في الميعاد.'],
    en: ['Your seat is confirmed', 'The driver accepted your booking. Meet them at the pickup time.'],
  },
  REJECTED: {
    ar: ['السواق رفض الحجز', 'الحجز ما اتقبلش، وفلوسك ما اتحركتش.'],
    en: ['The driver declined', 'The booking was not accepted, and nothing was charged.'],
  },
  COMPLETED: {
    ar: ['الرحلة خلصت', 'وصلت؟ الحجز اتسجل مكتمل.'],
    en: ['Ride completed', 'The booking is marked as completed.'],
  },
  NO_SHOW: {
    ar: ['الحجز اتسجل غياب', 'السواق سجل إنك ما حضرتش. لو ده غلط، كلّم الدعم.'],
    en: ['Marked as a no-show', 'The driver recorded that you did not show up. If that is wrong, contact support.'],
  },
  CANCELLED_BY_DRIVER: {
    ar: ['السواق لغى الرحلة', 'الرحلة اتلغت من ناحية السواق، والكرسي رجع متاح.'],
    en: ['The driver cancelled', 'The driver cancelled the ride and the seat is free again.'],
  },
};

providerDashboardRouter.post(
  '/bookings/:bookingId/decision',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const parsed = decisionInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const profile = await prisma.driverProfile.findUnique({ where: { userId } });
    if (!profile) throw HttpError.notFound('That account does not exist.');
    const booking = await prisma.rideBooking.findFirst({
      where: { id: String(req.params.bookingId), trip: { driverProfileId: profile.id } },
      include: { trip: true },
    });
    if (!booking) throw HttpError.notFound('That request does not exist.');

    const toStatus = RIDE_DECISION[parsed.data.decision] as RideBookingStatus;
    /* The state machine owns the answer: a finished booking cannot be decided
       again, and a request that was never accepted cannot be completed. */
    assertTransition('RIDE_BOOKING', booking.status, toStatus, 'This request has already been answered.');
    const reason = parsed.data.reason?.trim() ?? '';
    if (requiresReason(toStatus) && reason.length < 3) {
      throw HttpError.validation([{ path: ['reason'], message: 'Say why, so the student knows.' }]);
    }
    if (toStatus === 'ACCEPTED' && booking.trip.seatsBooked + booking.seats > booking.trip.seatsTotal) {
      throw new HttpError(409, 'CONFLICT', 'There are no seats left on that ride.');
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      /* Conditional on the status we read: two decisions arriving together
         cannot both go through. */
      const moved = await tx.rideBooking.updateMany({
        where: { id: booking.id, status: booking.status },
        data: {
          status: toStatus,
          decidedAt: now,
          cancelReason: requiresReason(toStatus) ? reason : booking.cancelReason,
        },
      });
      if (moved.count === 0) {
        throw new HttpError(409, 'CONFLICT', 'This request was answered a moment ago.');
      }
      await tx.rideBookingStatusEvent.create({
        data: { bookingId: booking.id, fromStatus: booking.status, toStatus, actorId: userId, reason: reason || null },
      });
      /* When the driver cancels, the money follows the seat: a ride that will not
         happen must not leave a payment waiting to be counted. */
      if (toStatus === 'CANCELLED_BY_DRIVER' || toStatus === 'REJECTED') {
        await tx.payment.updateMany({
          where: { rideBookingId: booking.id, status: { in: ['PENDING', 'AUTHORIZED'] } },
          data: { status: 'CANCELLED' },
        });
        await tx.payment.updateMany({
          where: { rideBookingId: booking.id, status: { in: ['PAID', 'PARTIALLY_REFUNDED'] } },
          data: { status: 'REFUNDED' },
        });
      }
      if (toStatus === 'ACCEPTED') {
        /* The seat is claimed by one statement that cannot go over the car:
           two requests accepted at the same moment both used to read the same
           seatsBooked and both add, and the ride sold more seats than it has.
           The database decides, and the loser is told the ride is full. */
        const claimed = await tx.$executeRaw`
          UPDATE "ride_trips"
             SET "seatsBooked" = "seatsBooked" + ${booking.seats}
           WHERE id = ${booking.tripId}
             AND "seatsBooked" + ${booking.seats} <= "seatsTotal"
        `;
        if (claimed === 0) {
          throw new HttpError(409, 'CONFLICT', 'There are no seats left on that ride.');
        }
      }
      if (toStatus === 'CANCELLED_BY_DRIVER' || toStatus === 'REJECTED') {
        await tx.$executeRaw`
          UPDATE "ride_trips"
             SET "seatsBooked" = GREATEST("seatsBooked" - ${booking.seats}, 0)
           WHERE id = ${booking.tripId}
        `;
      }
      const words = RIDE_WORDS[toStatus]!;
      await notifyUser(tx as unknown as PrismaClient, booking.studentId, 'RIDE', words.ar, words.en, {
        bookingId: booking.id,
        reference: booking.reference,
        status: toStatus,
        ...(reason ? { reason } : {}),
      });
      return tx.rideBooking.findUniqueOrThrow({ where: { id: booking.id } });
    });

    sendData(res, { booking: { id: updated.id, reference: updated.reference, status: updated.status } });
  }),
);

/* ------------------------------------------------------------ property owner */

providerDashboardRouter.get(
  '/dashboard/property',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw HttpError.notFound('That account does not exist.');
    const profile = await prisma.propertyOwnerProfile.findUnique({ where: { userId } });
    const verification = await currentRequest(userId, 'PROPERTY_OWNER');
    const where = { ownerProfileId: profile?.id ?? '__none__' };

    const [properties, requests, waiting, published, inReview, openValue] = await Promise.all([
      prisma.property.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { _count: { select: { requests: true } }, images: { orderBy: { position: 'asc' } } },
      }),
      prisma.housingRequest.findMany({
        where: { status: { in: ['SUBMITTED', 'VIEWED'] }, property: where },
        orderBy: { createdAt: 'asc' },
        take: 4,
        include: { property: true, student: true },
      }),
      prisma.housingRequest.count({ where: { status: { in: ['SUBMITTED', 'VIEWED'] }, property: where } }),
      prisma.property.count({ where: { ...where, status: 'AVAILABLE' } }),
      prisma.property.count({ where: { ...where, status: { in: ['PENDING_REVIEW', 'DRAFT'] } } }),
      prisma.property.aggregate({ where: { ...where, status: 'AVAILABLE' }, _sum: { monthlyRent: true } }),
    ]);

    sendData(res, {
      owner: {
        fullName: user.fullName,
        verificationStatus: verification?.status ?? 'NOT_SUBMITTED',
      },
      counts: {
        waiting,
        published,
        inReview,
        monthlyValue: money(openValue._sum.monthlyRent),
      },
      requests: requests.map((request) => ({
        id: request.id,
        reference: request.reference,
        student: request.student.fullName,
        property: request.property.title,
        area: request.property.area,
        city: request.property.city,
        monthlyRent: money(request.property.monthlyRent),
        message: request.message,
        moveIn: request.preferredMoveIn ? request.preferredMoveIn.toISOString() : null,
        createdAt: request.createdAt.toISOString(),
        status: request.status,
      })),
      properties: properties.map((property) => ({
        id: property.id,
        title: property.title,
        area: property.area,
        city: property.city,
        monthlyRent: money(property.monthlyRent),
        status: property.status,
        requests: property._count.requests,
        createdAt: property.createdAt.toISOString(),
        published: property.publishedAt !== null,
        description: property.description,
        addressLine: property.addressLine,
        propertyType: property.propertyType,
        rooms: property.rooms,
        bathrooms: property.bathrooms,
        furnishing: property.furnishing,
        amenities: property.amenities,
        nearUniversity: property.nearUniversity,
        images: property.images.map(({ id, url, alt }) => ({ id, url, alt })),
      })),
    });
  }),
);

const housingDecision = z.object({
  decision: z.enum(['ACCEPT', 'DECLINE']),
  reason: z.string().trim().max(400).optional(),
});

providerDashboardRouter.post(
  '/housing-requests/:requestId/decision',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = housingDecision.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const profile = await prisma.propertyOwnerProfile.findUnique({ where: { userId } });
    if (!profile) throw HttpError.notFound('That account does not exist.');
    const request = await prisma.housingRequest.findFirst({
      where: { id: String(req.params.requestId), property: { ownerProfileId: profile.id } },
      select: { id: true, status: true, propertyId: true, studentId: true, reference: true },
    });
    if (!request) throw HttpError.notFound('That request does not exist.');
    const toStatus = parsed.data.decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
    assertTransition('HOUSING_REQUEST', request.status, toStatus, 'This request has already been answered.');
    const reason = parsed.data.reason?.trim() ?? '';
    if (requiresReason(toStatus) && reason.length < 3) {
      throw HttpError.validation([{ path: ['reason'], message: 'Say why, so the student knows.' }]);
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const moved = await tx.housingRequest.updateMany({
        where: { id: request.id, status: request.status },
        data: { status: toStatus, decidedAt: now },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'This request was answered a moment ago.');
      /* An accepted request takes the unit: it leaves the catalogue, and every
         other student asking about it is told it is gone. Without this the same
         flat was promised to everyone who asked (review, 22 Dec 2026). */
      if (toStatus === 'ACCEPTED' && request.propertyId) {
        await tx.property.updateMany({
          where: { id: request.propertyId, status: 'AVAILABLE' },
          data: { status: 'RESERVED' },
        });
        await tx.housingRequest.updateMany({
          where: { propertyId: request.propertyId, id: { not: request.id }, status: { in: ['SUBMITTED', 'VIEWED'] } },
          data: { status: 'DECLINED', decidedAt: now },
        });
      }
      await tx.housingRequestStatusEvent.create({
        data: { requestId: request.id, fromStatus: request.status, toStatus, actorId: userId, reason: reason || null },
      });
      await notifyUser(
        tx as unknown as PrismaClient,
        request.studentId,
        'HOUSING',
        toStatus === 'ACCEPTED'
          ? ['صاحب الشقة قبل طلبك', 'طلبك على الشقة اتقبل. كلّمه على الرقم اللي سيبته.']
          : ['صاحب الشقة رفض الطلب', reason ? `سبب الرفض: ${reason}` : 'الطلب ما اتقبلش.'],
        toStatus === 'ACCEPTED'
          ? ['Your request was accepted', 'The owner accepted your request on the flat.']
          : ['The owner declined', reason ? `Reason: ${reason}` : 'The request was not accepted.'],
        { requestId: request.id, reference: request.reference, status: toStatus, ...(reason ? { reason } : {}) },
      );
      return tx.housingRequest.findUniqueOrThrow({ where: { id: request.id } });
    });

    sendData(res, { request: { id: updated.id, reference: updated.reference, status: updated.status } });
  }),
);

/* ---------------------------------------------------------- restaurant owner */

providerDashboardRouter.get(
  '/dashboard/restaurant',
  requireAuth,
  requireRole('RESTAURANT_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    /* Three lookups that do not depend on each other used to wait in a queue.
       Each one is a round trip to a database that is not on this machine, so the
       page waited three times over for no reason (review, 22 Dec 2026). */
    const [user, verification, restaurant] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId } }),
      currentRequest(userId, 'RESTAURANT_OWNER'),
      shopFor(userId, req.query.restaurantId),
    ]);
    if (!user) throw HttpError.notFound('That account does not exist.');
    const where = { restaurantId: restaurant?.id ?? '__none__' };

    /* The list used to be the five oldest orders ever, so a new order never
       appeared and the card could say "nothing in progress" while the counter
       beside it said one (deploy review, 23 Dec 2026). Active work comes first,
       oldest waiting at the top; finished orders follow, newest first. */
    const ACTIVE: OrderStatus[] = ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'ARRIVED'];
    const [activeOrders, finishedOrders, offers, waiting, inProgress, approvedOffers, sales, shops] = await Promise.all([
      prisma.order.findMany({
        where: { restaurantId: where.restaurantId, status: { in: ACTIVE } },
        orderBy: { createdAt: 'asc' },
        take: 10,
        include: { items: true, student: true },
      }),
      prisma.order.findMany({
        where: { restaurantId: where.restaurantId, status: { notIn: ACTIVE } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { items: true, student: true },
      }),
      prisma.offer.findMany({ where, orderBy: { createdAt: 'desc' }, take: 4 }),
      prisma.order.count({ where: { ...where, status: 'NEW' } }),
      prisma.order.count({ where: { ...where, status: { in: ['ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'ARRIVED'] } } }),
      prisma.offer.count({ where: { ...where, status: 'APPROVED' } }),
      /* The figure answers the screen it is on. When the desk is open on one
         shop, the total is that shop's; when no shop is picked, it is every
         shop the owner has. Previews never count. The answer says which one it
         is, so the label under the number cannot promise the wrong thing
         (deploy review, 23 Dec 2026). */
      prisma.order.aggregate({
        where: {
          ...(restaurant?.id ? { restaurantId: restaurant.id } : { restaurant: { ownerId: userId } }),
          status: 'COMPLETED',
          preview: false,
        },
        _sum: { total: true },
      }),
      /* The owner's shops come back with the page they open: a second request
         only to fill the picker made the desk wait twice (review, 23 Dec 2026). */
      prisma.restaurant.findMany({
        where: { ownerId: userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, nameEn: true, logoUrl: true, verificationStatus: true, isActive: true },
      }),
    ]);

    /* An order line keeps the name it was placed with, and that name has no
       English column. The offer it points at does, so the English page reads the
       offer's English name when there is one, and the snapshot when there is not
       (review, 23 Dec 2026). */
    const itemOfferIds = [...new Set([...activeOrders, ...finishedOrders].flatMap((order) => order.items.map((item) => item.offerId)))];
    const offerNames = itemOfferIds.length
      ? await prisma.offer.findMany({ where: { id: { in: itemOfferIds } }, select: { id: true, titleEn: true } })
      : [];
    const titleEnById = new Map(offerNames.map((row) => [row.id, row.titleEn]));

    /* A new order that landed on another of the owner's shops is not invisible:
       the desk says how many are waiting elsewhere and where. An order nobody
       sees is an order nobody cooks (owner, 25 Dec 2026). */
    const otherWaiting = shops.length > 1
      ? await prisma.order.groupBy({
          by: ['restaurantId'],
          where: { restaurantId: { in: shops.map((shop) => shop.id).filter((id) => id !== restaurant?.id) }, status: 'NEW' },
          _count: { _all: true },
        })
      : [];
    const waitingElsewhere = otherWaiting.map((row) => ({
      restaurantId: row.restaurantId,
      name: shops.find((shop) => shop.id === row.restaurantId)?.name ?? '',
      count: row._count._all,
    }));

    sendData(res, {
      shops,
      waitingElsewhere,
      business: {
        name: restaurant?.name ?? null,
        /* The English label the shop was registered with, so the English page is
           not half Arabic (review, 22 Dec 2026). */
        nameEn: restaurant?.nameEn ?? null,
        area: restaurant?.area ?? null,
        verificationStatus: verification?.status ?? 'NOT_SUBMITTED',
        active: restaurant?.isActive ?? false,
      },
      counts: {
        waiting,
        inProgress,
        approvedOffers,
        sales: money(sales._sum.total),
        salesScope: restaurant?.id ? 'shop' : 'all',
      },
      orders: [...activeOrders, ...finishedOrders].map((order) => ({
        id: order.id,
        reference: order.reference,
        student: order.student.fullName,
        itemCount: order.items.length,
        total: money(order.total),
        subtotal: money(order.subtotal),
        deliveryFee: money(order.deliveryFee),
        status: order.status,
        fulfillmentType: order.fulfillmentType,
        createdAt: order.createdAt.toISOString(),
        updatedAt: order.updatedAt.toISOString(),
        estimatedReadyAt: order.estimatedReadyAt ? order.estimatedReadyAt.toISOString() : null,
        note: order.note,
        /* The line is a snapshot taken when the order was placed: it has one
           language, the one the shop uses, and there is no English column to
           fall back to. */
        firstItem: order.items[0]?.titleSnapshot ?? null,
        // The lines behind the order, as they were priced when it was placed.
        items: order.items.map((item) => ({
          id: item.id,
          title: item.titleSnapshot,
          titleEn: titleEnById.get(item.offerId) ?? null,
          quantity: item.quantity,
          unitPrice: money(item.unitPrice),
          lineTotal: money(item.lineTotal),
          note: item.note,
        })),
      })),
      offers: offers.map((offer) => ({
        id: offer.id,
        title: offer.title,
        titleEn: offer.titleEn ?? null,
        description: offer.description,
        price: money(offer.price),
        status: offer.status,
        quantityAvailable: offer.quantityAvailable,
        pickupEnabled: offer.pickupEnabled,
        deliveryEnabled: offer.deliveryEnabled,
        preparationMinutes: offer.preparationMinutes,
        startsAt: offer.startsAt.toISOString(),
        endsAt: offer.endsAt.toISOString(),
      })),
    });
  }),
);

const ORDER_WORDS: Record<string, { ar: [string, string]; en: [string, string] } | undefined> = {
  ACCEPTED: { ar: ['المطعم قبل طلبك', 'طلبك دخل المطبخ.'], en: ['Order accepted', 'The kitchen took your order.'] },
  PREPARING: { ar: ['طلبك بيتحضر', 'المطبخ بدأ يحضر طلبك.'], en: ['Your order is being prepared', 'The kitchen started on it.'] },
  READY: { ar: ['طلبك جاهز', 'طلبك جاهز للاستلام.'], en: ['Your order is ready', 'It is ready for pickup.'] },
  OUT_FOR_DELIVERY: { ar: ['طلبك في الطريق', 'الطلب خرج للتوصيل.'], en: ['On the way', 'Your order left for delivery.'] },
  COMPLETED: { ar: ['طلبك خلص', 'اتسلم واتسجل مكتمل.'], en: ['Order completed', 'Delivered and marked complete.'] },
  CANCELLED: { ar: ['المطعم لغى الطلب', 'الطلب اتلغى والمبلغ ما اتحصلش.'], en: ['Order cancelled', 'The order was cancelled and nothing was charged.'] },
};

/**
 * What the shop's last thirty days say: how much came in, what people ordered
 * most, which hours are busy, and how many came back. Numbers the owner can act
 * on, over the same rows the orders screen reads (owner, 23 Dec 2026).
 */
providerDashboardRouter.get(
  '/analytics',
  requireAuth,
  requireRole('RESTAURANT_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const shop = await shopFor(userId, req.query.restaurantId);
    const since = new Date(Date.now() - 30 * 86_400_000);
    const orders = await prisma.order.findMany({
      where: {
        ...(shop?.id ? { restaurantId: shop.id } : { restaurant: { ownerId: userId } }),
        preview: false,
        status: 'COMPLETED',
        completedAt: { gte: since },
      },
      select: {
        id: true,
        total: true,
        completedAt: true,
        studentId: true,
        items: { select: { titleSnapshot: true, quantity: true } },
      },
      take: 2000,
    });
    const revenue = orders.reduce((sum, order) => sum + Number(order.total), 0);
    const items = new Map<string, number>();
    const hours = new Array<number>(24).fill(0);
    const students = new Map<string, number>();
    for (const order of orders) {
      for (const line of order.items) items.set(line.titleSnapshot, (items.get(line.titleSnapshot) ?? 0) + line.quantity);
      if (order.completedAt) hours[order.completedAt.getHours()] = (hours[order.completedAt.getHours()] ?? 0) + 1;
      students.set(order.studentId, (students.get(order.studentId) ?? 0) + 1);
    }
    const top = [...items.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([label, count]) => ({ label, count }));
    const busiest = hours
      .map((count, hour) => ({ hour, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 4)
      .filter((row) => row.count > 0);
    const returning = [...students.values()].filter((count) => count > 1).length;
    sendData(res, {
      window: '30d',
      orders: orders.length,
      revenue: revenue.toFixed(2),
      averageOrder: orders.length === 0 ? null : (revenue / orders.length).toFixed(2),
      customers: students.size,
      returning,
      topItems: top,
      busiestHours: busiest,
    });
  }),
);

const orderStatusInput = z.object({
  status: z.enum(['ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'ARRIVED', 'COMPLETED', 'CANCELLED']),
  reason: z.string().trim().max(300).optional(),
  /* Proof that the food reached the door: a picture the courier took, and one
     line about where it was left. Both are optional, but when the order is
     completed they are kept with the moment it happened (owner, 23 Dec 2026). */
  proofUrl: z.string().trim().url().max(600).optional(),
  proofNote: z.string().trim().max(300).optional(),
});

/** The kitchen moves an order along its own machine; completing it settles the cash payment. */
providerDashboardRouter.post(
  '/orders/:orderId/status',
  requireAuth,
  requireRole('RESTAURANT_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = orderStatusInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const order = await prisma.order.findFirst({
      where: { id: String(req.params.orderId), restaurant: { ownerId: req.auth!.userId } },
      include: { payments: true },
    });
    if (!order) throw HttpError.notFound('That order does not exist.');

    const next = parsed.data.status;
    assertTransition('ORDER', order.status, next, 'That order cannot move there from its current state.');
    const reason = parsed.data.reason?.trim() ?? '';
    if (requiresReason(next) && reason.length < 3) {
      throw HttpError.validation([{ path: ['reason'], message: 'Say why, so the student knows.' }]);
    }

    const now = new Date();
    const settle = next === 'COMPLETED';
    await prisma.$transaction(async (tx) => {
      const moved = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: {
          status: next,
          completedAt: settle ? now : order.completedAt,
          deliveredAt: settle ? now : order.deliveredAt,
          deliveryProofUrl: settle ? parsed.data.proofUrl ?? order.deliveryProofUrl : order.deliveryProofUrl,
          deliveryProofNote: settle ? parsed.data.proofNote ?? order.deliveryProofNote : order.deliveryProofNote,
          cancelledAt: next === 'CANCELLED' ? now : order.cancelledAt,
          rejectionReason: next === 'CANCELLED' ? reason || null : order.rejectionReason,
        },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That order moved a moment ago.');
      await tx.orderStatusEvent.create({
        data: { orderId: order.id, fromStatus: order.status, toStatus: next, actorId: req.auth!.userId, reason: parsed.data.reason ?? null },
      });
      if (settle) {
        for (const payment of order.payments) {
          if (payment.status === 'PENDING') {
            await tx.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'PAID', paidAt: now } });
            await tx.paymentStatusEvent.create({
              data: { paymentId: payment.id, fromStatus: 'PENDING', toStatus: 'PAID', actorId: req.auth!.userId, reason: 'Cash handed over' },
            });
          }
        }
      }
      if (next === 'CANCELLED') {
        for (const payment of order.payments) {
          if (payment.status === 'PENDING') {
            await tx.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
            await tx.paymentStatusEvent.create({
              data: { paymentId: payment.id, fromStatus: 'PENDING', toStatus: 'CANCELLED', actorId: req.auth!.userId, reason: parsed.data.reason ?? null },
            });
          }
        }
        /* The stock the order took goes back on the shelf. The student's own
           cancel already did this; the kitchen's did not, so every cancellation
           from the provider side lost a unit for good (review, 21 Dec 2026).
           The status change above is conditional, so only the transition that
           actually happened gets here and the stock cannot come back twice. */
        const items = await tx.orderItem.findMany({ where: { orderId: order.id }, select: { offerId: true, quantity: true } });
        for (const item of items) {
          await tx.offer.update({ where: { id: item.offerId }, data: { quantityAvailable: { increment: item.quantity } } });
        }
      }
      const words = ORDER_WORDS[next];
      if (words) {
        await notifyUser(tx as unknown as PrismaClient, order.studentId, 'OFFER', words.ar, words.en, {
          orderId: order.id,
          reference: order.reference,
          status: next,
          ...(reason ? { reason } : {}),
        });
      }
    });
    sendData(res, { order: { id: order.id, reference: order.reference, status: next } });
  }),
);

providerDashboardRouter.post(
  '/orders/:orderId/accept',
  requireAuth,
  requireRole('RESTAURANT_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const order = await prisma.order.findFirst({
      where: { id: String(req.params.orderId), restaurant: { ownerId: userId } },
    });
    if (!order) throw HttpError.notFound('That order does not exist.');
    assertTransition('ORDER', order.status, 'ACCEPTED', 'This order has already been answered.');

    const updated = await prisma.$transaction(async (tx) => {
      const moved = await tx.order.updateMany({ where: { id: order.id, status: order.status }, data: { status: 'ACCEPTED' } });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That order moved a moment ago.');
      await tx.orderStatusEvent.create({
        data: { orderId: order.id, fromStatus: order.status, toStatus: 'ACCEPTED', actorId: userId },
      });
      await notifyUser(tx as unknown as PrismaClient, order.studentId, 'OFFER', ORDER_WORDS.ACCEPTED!.ar, ORDER_WORDS.ACCEPTED!.en, {
        orderId: order.id,
        reference: order.reference,
        status: 'ACCEPTED',
      });
      return tx.order.findUniqueOrThrow({ where: { id: order.id } });
    });

    sendData(res, { order: { id: updated.id, reference: updated.reference, status: updated.status } });
  }),
);
