import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import type { PrismaClient } from '@prisma/client';
import { idempotent } from '../../lib/idempotency.js';
import { notifyUser } from '../../lib/notify.js';
import { assertTransition, requiresReason } from '../../lib/lifecycle.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole, requireVerified } from '../../middleware/auth.js';

/**
 * What a student commits: a seat on a ride, a request on a flat, an order from
 * an offer. Every route here is the backend's own authority - the role, the
 * verified account, the published state of the listing and the money are all
 * re-checked against the database, never taken from the page that called it.
 */
export const bookingRouter: Router = Router();

/* Six bytes, not three: the reference is read out loud and typed into a phone,
   so it has to be long enough that two of them never collide. */
const reference = (prefix: string) => `SAHL-${prefix}-${randomBytes(6).toString('hex').toUpperCase()}`;
const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);
const money = (value: number) => (value / 100).toFixed(2);
const mobile = z.string().trim().regex(/^(?:\+20|0)1[0125][0-9]{8}$/);
const id = z.string().trim().regex(/^[a-z0-9]{8,40}$/i);

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw HttpError.validation(parsed.error.issues);
  return parsed.data;
}

const notify = notifyUser;

/* --------------------------------------------------------------- rides */

const rideInput = z.object({
  tripId: id,
  seats: z.coerce.number().int().min(1).max(4),
  note: z.string().trim().max(400).optional(),
});

bookingRouter.post(
  '/me/ride-bookings',
  requireAuth,
  requireVerified,
  requireRole('STUDENT'),
  idempotent('RIDE_BOOKING'),
  asyncHandler(async (req, res) => {
    const input = parse(rideInput, req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;

    const trip = await prisma.rideTrip.findUnique({
      where: { id: input.tripId },
      include: { driverProfile: true, vehicle: { select: { status: true } } },
    });
    if (!trip || trip.status !== 'PUBLISHED' || trip.publishedAt === null || trip.publishedAt.getTime() > Date.now()) {
      throw HttpError.notFound('That ride is not open for booking.');
    }
    if (trip.departAt.getTime() <= Date.now()) {
      throw new HttpError(409, 'CONFLICT', 'That ride has already left.');
    }
    /* The catalog only lists rides whose car and driver are approved. The
       booking has to ask the same question, or a ride that was taken down can
       still be booked from an old link. */
    if (trip.vehicle.status !== 'VERIFIED') {
      throw new HttpError(409, 'CONFLICT', 'That car is not approved for rides yet.');
    }
    const approvedDriver = await prisma.user.findFirst({
      where: {
        id: trip.driverProfile.userId,
        status: 'ACTIVE',
        deletedAt: null,
        verificationRequests: { some: { status: 'VERIFIED', role: 'DRIVER' }, none: { status: 'SUSPENDED', role: 'DRIVER' } },
      },
      select: { id: true },
    });
    if (!approvedDriver) {
      throw new HttpError(409, 'CONFLICT', 'That driver is not approved to take bookings yet.');
    }
    if (trip.seatsTotal - trip.seatsBooked < input.seats) {
      throw new HttpError(409, 'CONFLICT', 'There are not enough seats left on that ride.');
    }
    const existing = await prisma.rideBooking.findFirst({
      where: { tripId: trip.id, studentId, status: { in: ['REQUESTED', 'ACCEPTED'] } },
    });
    if (existing) {
      throw new HttpError(409, 'CONFLICT', 'You already have a seat request on that ride.', {
        reference: existing.reference,
      });
    }

    const total = money(cents(trip.seatPrice) * input.seats);
    const booking = await prisma.$transaction(async (tx) => {
      const created = await tx.rideBooking.create({
        data: {
        preview: Boolean(req.auth!.previewRole),
          reference: reference('R'),
          tripId: trip.id,
          studentId,
          seats: input.seats,
          totalAmount: total,
          note: input.note ?? null,
        },
      });
      await tx.rideBookingStatusEvent.create({
        data: { bookingId: created.id, toStatus: 'REQUESTED', actorId: studentId },
      });
      await tx.payment.create({
        data: {
          reference: reference('P'),
          purpose: 'RIDE_BOOKING',
          amount: total,
          method: 'CASH_ON_PICKUP',
          status: 'PENDING',
          rideBookingId: created.id,
          payerId: studentId,
          note: 'Cash to the driver',
        },
      });
      await notify(
        tx as unknown as PrismaClient,
        trip.driverProfile.userId,
        'RIDE',
        ['طلب مقعد جديد', `طلب مقعد على رحلتك إلى ${trip.destinationLabel}.`],
        ['New seat request', `A student asked for a seat on your ride to ${trip.destinationLabel}.`],
        { bookingId: created.id },
      );
      return created;
    });

    sendData(
      res,
      {
        booking: {
          id: booking.id,
          reference: booking.reference,
          status: booking.status,
          seats: booking.seats,
          totalAmount: money(cents(booking.totalAmount)),
        },
      },
      201,
    );
  }),
);

/* -------------------------------------------------------------- housing */

const housingInputShape = z.object({
  propertyId: id,
  /* RENT asks about renting the place; VIEWING asks for an appointment to see
     it, and then the time is required. */
  kind: z.enum(['RENT', 'VIEWING']).default('RENT'),
  viewingAt: z.string().datetime({ offset: true }).optional(),
  message: z.string().trim().max(600).optional(),
  contactPhone: mobile,
  preferredMoveIn: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

/* A viewing without a time is not a viewing, and a time in the past is not one
   either. The message says which of the two is wrong. */
const housingInput = housingInputShape
  .refine((value) => value.kind !== 'VIEWING' || Boolean(value.viewingAt), {
    message: 'Pick a day and a time for the visit.',
    path: ['viewingAt'],
  })
  .refine((value) => value.kind !== 'VIEWING' || !value.viewingAt || new Date(value.viewingAt).getTime() > Date.now(), {
    message: 'That time has already passed.',
    path: ['viewingAt'],
  });

bookingRouter.post(
  '/me/housing-requests',
  requireAuth,
  requireVerified,
  requireRole('STUDENT'),
  idempotent('HOUSING_REQUEST'),
  asyncHandler(async (req, res) => {
    const input = parse(housingInput, req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;

    const property = await prisma.property.findUnique({
      where: { id: input.propertyId },
      include: { ownerProfile: true },
    });
    if (!property || property.status !== 'AVAILABLE' || property.publishedAt === null || property.publishedAt.getTime() > Date.now()) {
      throw HttpError.notFound('That property is not open.');
    }
    /* Same rule as the housing catalog: an unpublished unit or a suspended
       owner is not open for requests. */
    const approvedOwner = await prisma.user.findFirst({
      where: {
        id: property.ownerProfile.userId,
        status: 'ACTIVE',
        deletedAt: null,
        verificationRequests: {
          some: { status: 'VERIFIED', role: 'PROPERTY_OWNER' },
          none: { status: 'SUSPENDED', role: 'PROPERTY_OWNER' },
        },
      },
      select: { id: true },
    });
    if (!approvedOwner) {
      throw new HttpError(409, 'CONFLICT', 'That owner is not approved to take requests yet.');
    }
    /* One open request per kind: asking to see a place and asking to take it are
       two different questions, and a student who asked for a viewing was being
       refused the rental because of it. */
    const existing = await prisma.housingRequest.findFirst({
      where: {
        propertyId: property.id,
        studentId,
        kind: input.kind ?? 'RENT',
        status: { in: ['SUBMITTED', 'VIEWED', 'ACCEPTED'] },
      },
    });
    if (existing) {
      throw new HttpError(409, 'CONFLICT', 'You already have an open request on that property.', {
        reference: existing.reference,
      });
    }

    const request = await prisma.$transaction(async (tx) => {
      const created = await tx.housingRequest.create({
        data: {
        preview: Boolean(req.auth!.previewRole),
          reference: reference('H'),
          propertyId: property.id,
          studentId,
          kind: input.kind,
          viewingAt: input.kind === 'VIEWING' && input.viewingAt ? new Date(input.viewingAt) : null,
          message: input.message ?? null,
          contactPhone: input.contactPhone,
          preferredMoveIn: input.preferredMoveIn ? new Date(`${input.preferredMoveIn}T00:00:00Z`) : null,
        },
      });
      await tx.housingRequestStatusEvent.create({
        data: { requestId: created.id, toStatus: 'SUBMITTED', actorId: studentId },
      });
      await notify(
        tx as unknown as PrismaClient,
        property.ownerProfile.userId,
        'HOUSING',
        ['طلب سكن جديد', `طالب بعت طلب على «${property.title}».`],
        ['New housing request', `A student sent a request on "${property.title}".`],
        { requestId: created.id },
      );
      return created;
    });

    sendData(
      res,
      {
        request: {
          id: request.id,
          reference: request.reference,
          status: request.status,
          preferredMoveIn: request.preferredMoveIn,
        },
      },
      201,
    );
  }),
);

/* --------------------------------------------------------------- orders */

const orderInput = z
  .object({
    offerId: id,
    quantity: z.coerce.number().int().min(1).max(20),
    fulfillmentType: z.enum(['PICKUP', 'DELIVERY']),
    note: z.string().trim().max(400).optional(),
    address: z
      .object({
        line1: z.string().trim().min(4).max(160),
        area: z.string().trim().min(2).max(80),
        city: z.string().trim().min(2).max(80).default('Tanta'),
        notes: z.string().trim().max(200).optional(),
        phone: mobile,
      })
      .optional(),
  })
  .refine((v) => v.fulfillmentType !== 'DELIVERY' || !!v.address, {
    path: ['address'],
    message: 'A delivery order needs an address.',
  });

bookingRouter.post(
  '/me/orders',
  requireAuth,
  requireVerified,
  requireRole('STUDENT'),
  idempotent('FOOD_ORDER'),
  asyncHandler(async (req, res) => {
    const input = parse(orderInput, req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;

    const offer = await prisma.offer.findUnique({
      where: { id: input.offerId },
      include: { restaurant: { include: { owner: { select: { status: true, deletedAt: true } } } } },
    });
    if (!offer || offer.status !== 'APPROVED' || offer.approvedAt === null) {
      throw HttpError.notFound('That offer is not available.');
    }
    if (offer.kind !== 'FOOD' || !offer.restaurant) {
      throw new HttpError(409, 'CONFLICT', 'That offer is not something you can order.');
    }
    /* The catalog hides a kitchen that is closed, unverified or run by a
       suspended account. An order from an old link gets the same answer. */
    if (!offer.restaurant.isActive || offer.restaurant.verificationStatus !== 'VERIFIED') {
      throw new HttpError(409, 'CONFLICT', 'That kitchen is not taking orders right now.');
    }
    if (offer.restaurant.owner.status !== 'ACTIVE' || offer.restaurant.owner.deletedAt !== null) {
      throw new HttpError(409, 'CONFLICT', 'That kitchen is not taking orders right now.');
    }
    /* The window runs both ways: an offer that has not started yet cannot be
       ordered, and one that has ended cannot either (review, 20 Dec 2026). */
    const now = Date.now();
    if (offer.startsAt.getTime() > now) {
      throw new HttpError(409, 'CONFLICT', 'That offer has not started yet.', { startsAt: offer.startsAt.toISOString() });
    }
    if (offer.endsAt.getTime() <= now) throw new HttpError(409, 'CONFLICT', 'That offer has ended.');
    if (offer.quantityAvailable !== null && offer.quantityAvailable < input.quantity) {
      throw new HttpError(409, 'CONFLICT', 'That many are not available right now.');
    }
    if (input.fulfillmentType === 'DELIVERY' && !offer.deliveryEnabled) {
      throw new HttpError(409, 'CONFLICT', 'That kitchen does not deliver.');
    }
    if (input.fulfillmentType === 'PICKUP' && !offer.pickupEnabled) {
      throw new HttpError(409, 'CONFLICT', 'That kitchen is delivery only.');
    }

    /* An offer with no price cannot be ordered: the till used to read the
       missing price as zero (audit 6.1). */
    if (offer.price === null || Number(offer.price) <= 0) {
      throw new HttpError(409, 'CONFLICT', 'That offer has no price yet, so it cannot be ordered.');
    }
    const unit = cents(offer.price);
    const subtotal = unit * input.quantity;
    const deliveryFee = input.fulfillmentType === 'DELIVERY' ? cents(offer.deliveryFee) : 0;
    const total = subtotal + deliveryFee;

    const order = await prisma.$transaction(async (tx) => {
      let addressId: string | null = null;
      if (input.fulfillmentType === 'DELIVERY' && input.address) {
        const address = await tx.deliveryAddress.create({
          data: {
            studentId,
            line1: input.address.line1,
            area: input.address.area,
            city: input.address.city,
            notes: input.address.notes ?? null,
            phone: input.address.phone,
          },
        });
        addressId = address.id;
      }
      const created = await tx.order.create({
        data: {
        preview: Boolean(req.auth!.previewRole),
          reference: reference('O'),
          restaurantId: offer.restaurantId!,
          studentId,
          fulfillmentType: input.fulfillmentType,
          deliveryAddressId: addressId,
          subtotal: money(subtotal),
          deliveryFee: money(deliveryFee),
          total: money(total),
          note: input.note ?? null,
          items: {
            create: [
              {
                offerId: offer.id,
                titleSnapshot: offer.title,
                unitPrice: money(unit),
                quantity: input.quantity,
                lineTotal: money(subtotal),
              },
            ],
          },
        },
      });
      await tx.orderStatusEvent.create({
        data: { orderId: created.id, toStatus: 'NEW', actorId: studentId },
      });
      await tx.payment.create({
        data: {
          reference: reference('P'),
          purpose: 'RESTAURANT',
          amount: money(total),
          method: input.fulfillmentType === 'DELIVERY' ? 'CASH_ON_DELIVERY' : 'CASH_ON_PICKUP',
          status: 'PENDING',
          orderId: created.id,
          payerId: studentId,
          note: 'Cash on handover',
        },
      });
      /* The stock is taken with a condition, not after a read: two orders that
         arrive together cannot both pass a check that happened earlier. */
      if (offer.quantityAvailable !== null) {
        const taken = await tx.offer.updateMany({
          where: { id: offer.id, quantityAvailable: { gte: input.quantity } },
          data: { quantityAvailable: { decrement: input.quantity } },
        });
        if (taken.count === 0) {
          throw new HttpError(409, 'CONFLICT', 'That many are not available right now.');
        }
      }
      await notify(
        tx as unknown as PrismaClient,
        offer.restaurant!.ownerId,
        'OFFER',
        ['طلب جديد', `طلب جديد على «${offer.title}».`],
        ['New order', `A new order came in for "${offer.title}".`],
        { orderId: created.id },
      );
      return created;
    });

    sendData(
      res,
      {
        order: {
          id: order.id,
          reference: order.reference,
          status: order.status,
          subtotal: money(subtotal),
          deliveryFee: money(deliveryFee),
          total: money(total),
        },
      },
      201,
    );
  }),
);

/* ------------------------------------------------- my own activity */

bookingRouter.get(
  '/me/activity',
  requireAuth,
  requireRole('STUDENT'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;

    const [bookings, requests, orders] = await Promise.all([
      prisma.rideBooking.findMany({
        where: { studentId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { trip: { include: { driverProfile: { include: { user: true } }, vehicle: true } } },
      }),
      prisma.housingRequest.findMany({
        where: { studentId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: {
          property: { include: { images: { orderBy: { position: 'asc' }, take: 1 } } },
          statusEvents: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      }),
      prisma.order.findMany({
        where: { studentId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { restaurant: true, items: true, payments: { select: { status: true, method: true } } },
      }),
    ]);

    res.setHeader('cache-control', 'no-store');
    sendData(res, {
      bookings: bookings.map((b) => ({
        id: b.id,
        reference: b.reference,
        status: b.status,
        seats: b.seats,
        totalAmount: money(cents(b.totalAmount)),
        createdAt: b.createdAt,
        reason: b.cancelReason,
        origin: b.trip.originLabel,
        destination: b.trip.destinationLabel,
        departAt: b.trip.departAt,
        driverName: b.trip.driverProfile.user.fullName,
        vehicle: `${b.trip.vehicle.make} ${b.trip.vehicle.model}`,
      })),
      requests: requests.map((r) => ({
        id: r.id,
        reference: r.reference,
        status: r.status,
        /* The owner's reason, read from the last status change so the student
           is never told "declined" without knowing why (audit 3.1). */
        reason: r.statusEvents[0]?.reason ?? null,
        createdAt: r.createdAt,
        preferredMoveIn: r.preferredMoveIn,
        propertyId: r.propertyId,
        title: r.property.title,
        area: r.property.area,
        monthlyRent: money(cents(r.property.monthlyRent)),
        image: r.property.images[0]?.url ?? null,
      })),
      orders: orders.map((o) => ({
        id: o.id,
        reference: o.reference,
        status: o.status,
        fulfillmentType: o.fulfillmentType,
        total: money(cents(o.total)),
        createdAt: o.createdAt,
        restaurant: o.restaurant.name,
        payment: o.payments[0] ? { status: o.payments[0].status, method: o.payments[0].method } : null,
        items: o.items.map((i) => ({ title: i.titleSnapshot, quantity: i.quantity, lineTotal: money(cents(i.lineTotal)) })),
      })),
    });
  }),
);

/* ------------------------------------------------- withdrawing own work */

bookingRouter.post(
  '/me/ride-bookings/:id/cancel',
  requireAuth,
  requireRole('STUDENT'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;
    const booking = await prisma.rideBooking.findFirst({ where: { id: String(req.params.id), studentId } });
    if (!booking) throw HttpError.notFound('That booking does not exist.');
    assertTransition('RIDE_BOOKING', booking.status, 'CANCELLED_BY_STUDENT', 'This booking can no longer be cancelled.');
    const wasAccepted = booking.status === 'ACCEPTED';
    const trip = await prisma.rideTrip.findUnique({ where: { id: booking.tripId }, include: { driverProfile: true } });
    await prisma.$transaction(async (tx) => {
      const moved = await tx.rideBooking.updateMany({
        where: { id: booking.id, status: booking.status },
        data: { status: 'CANCELLED_BY_STUDENT', decidedAt: new Date() },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That booking was already cancelled.');
      await tx.rideBookingStatusEvent.create({
        data: { bookingId: booking.id, fromStatus: booking.status, toStatus: 'CANCELLED_BY_STUDENT', actorId: studentId },
      });
      if (wasAccepted) {
        /* Never below zero, whatever the row says. */
        await tx.$executeRaw`
          UPDATE "ride_trips"
             SET "seatsBooked" = GREATEST("seatsBooked" - ${booking.seats}, 0)
           WHERE id = ${booking.tripId}
        `;
      }
      if (trip) {
        await notifyUser(
          tx as unknown as PrismaClient,
          trip.driverProfile.userId,
          'RIDE',
          ['الطالب لغى الحجز', `حجز ${booking.reference} اتلغى من ناحية الطالب.`],
          ['The student cancelled', `Booking ${booking.reference} was cancelled by the student.`],
          { bookingId: booking.id, reference: booking.reference, status: 'CANCELLED_BY_STUDENT' },
        );
      }
    });
    sendData(res, { booking: { id: booking.id, status: 'CANCELLED_BY_STUDENT' } });
  }),
);

bookingRouter.post(
  '/me/housing-requests/:id/withdraw',
  requireAuth,
  requireRole('STUDENT'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;
    const request = await prisma.housingRequest.findFirst({ where: { id: String(req.params.id), studentId } });
    if (!request) throw HttpError.notFound('That request does not exist.');
    assertTransition('HOUSING_REQUEST', request.status, 'WITHDRAWN', 'This request can no longer be withdrawn.');
    const property = await prisma.property.findUnique({ where: { id: request.propertyId }, include: { ownerProfile: true } });
    await prisma.$transaction(async (tx) => {
      const moved = await tx.housingRequest.updateMany({
        where: { id: request.id, status: request.status },
        data: { status: 'WITHDRAWN', decidedAt: new Date() },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That request was already withdrawn.');
      await tx.housingRequestStatusEvent.create({
        data: { requestId: request.id, fromStatus: request.status, toStatus: 'WITHDRAWN', actorId: studentId },
      });
      if (property) {
        await notifyUser(
          tx as unknown as PrismaClient,
          property.ownerProfile.userId,
          'HOUSING',
          ['الطالب سحب الطلب', `الطلب ${request.reference} اتسحب من ناحية الطالب.`],
          ['The student withdrew', `Request ${request.reference} was withdrawn by the student.`],
          { requestId: request.id, reference: request.reference, status: 'WITHDRAWN' },
        );
      }
    });
    sendData(res, { request: { id: request.id, status: 'WITHDRAWN' } });
  }),
);

bookingRouter.post(
  '/me/orders/:id/cancel',
  requireAuth,
  requireRole('STUDENT'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;
    const order = await prisma.order.findFirst({ where: { id: String(req.params.id), studentId } });
    if (!order) throw HttpError.notFound('That order does not exist.');
    assertTransition('ORDER', order.status, 'CANCELLED', 'The kitchen already answered this order.');
    await prisma.$transaction(async (tx) => {
      /* The conditional update is what keeps one order from giving the stock
         back twice when two cancels arrive together. */
      /* Conditional on the status that was read, so an order the kitchen has
         already accepted can still be cancelled by the student, and two cancels
         arriving together cannot give the stock back twice. */
      const cancelled = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      if (cancelled.count === 0) {
        throw new HttpError(409, 'CONFLICT', 'This order changed a moment ago. Reload and try again.');
      }
      await tx.orderStatusEvent.create({
        data: { orderId: order.id, fromStatus: order.status, toStatus: 'CANCELLED', actorId: studentId },
      });
      /* A cancelled order is not owed anything: the payment goes with it. */
      await tx.payment.updateMany({
        where: { orderId: order.id, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      const items = await tx.orderItem.findMany({ where: { orderId: order.id }, select: { offerId: true, quantity: true } });
      for (const item of items) {
        await tx.offer.update({
          where: { id: item.offerId },
          data: { quantityAvailable: { increment: item.quantity } },
        });
      }
    });
    sendData(res, { order: { id: order.id, status: 'CANCELLED' } });
  }),
);

/* ------------------------------------------------------- notifications */

bookingRouter.get(
  '/me/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 40 }),
      prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    res.setHeader('cache-control', 'no-store');
    sendData(res, {
      unread,
      notifications: items.map((n) => ({
        id: n.id,
        type: n.type,
        titleAr: n.titleAr,
        titleEn: n.titleEn,
        bodyAr: n.bodyAr,
        bodyEn: n.bodyEn,
        readAt: n.readAt,
        createdAt: n.createdAt,
      })),
    });
  }),
);

bookingRouter.post(
  '/me/notifications/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const input = parse(z.object({ id: id.optional(), all: z.boolean().optional() }), req.body);
    const result = input.all
      ? await prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } })
      : await prisma.notification.updateMany({
          where: { userId, id: input.id, readAt: null },
          data: { readAt: new Date() },
        });
    sendData(res, { marked: result.count });
  }),
);

/* ------------------------------------------------------------- profile */

bookingRouter.get(
  '/me/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user) throw HttpError.notFound('That account does not exist.');
    sendData(res, {
      profile: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        preferredLocale: user.preferredLocale,
        emailVerified: user.emailVerifiedAt !== null,
        phoneVerified: user.phoneVerifiedAt !== null,
        createdAt: user.createdAt,
      },
    });
  }),
);

bookingRouter.patch(
  '/me/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        fullName: z.string().trim().min(3).max(80).optional(),
        preferredLocale: z.enum(['AR', 'EN']).optional(),
      }),
      req.body,
    );
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    if (!input.fullName && !input.preferredLocale) throw HttpError.validation([]);
    const user = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { ...(input.fullName ? { fullName: input.fullName } : {}), ...(input.preferredLocale ? { preferredLocale: input.preferredLocale } : {}) },
    });
    sendData(res, {
      profile: { id: user.id, fullName: user.fullName, preferredLocale: user.preferredLocale },
    });
  }),
);

/* ---------------------------------------------------------- reservations */

const reservationInput = z.object({
  restaurantId: id,
  startsAt: z.string().trim().min(10),
  partySize: z.coerce.number().int().min(1).max(12),
  contactPhone: mobile,
  note: z.string().trim().max(400).optional(),
});

/** Two hours either side counts as the same sitting when we look for a free table. */
const SITTING_MS = 2 * 60 * 60 * 1000;

const CAIRO_DAYS: Record<string, string> = {
  Sun: 'SUNDAY',
  Mon: 'MONDAY',
  Tue: 'TUESDAY',
  Wed: 'WEDNESDAY',
  Thu: 'THURSDAY',
  Fri: 'FRIDAY',
  Sat: 'SATURDAY',
};

/** The day and the minute of the day a booking lands on, in Cairo wall time. */
function cairoSitting(at: Date): { day: string; minute: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(at);
  const weekday = parts.find((part) => part.type === 'weekday')?.value ?? 'Sun';
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');
  return { day: CAIRO_DAYS[weekday] ?? 'SUNDAY', minute: hour * 60 + minute };
}

bookingRouter.post(
  '/me/reservations',
  requireAuth,
  requireVerified,
  requireRole('STUDENT'),
  idempotent('TABLE_RESERVATION'),
  asyncHandler(async (req, res) => {
    const input = parse(reservationInput, req.body);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;

    const startsAt = new Date(input.startsAt);
    if (Number.isNaN(startsAt.getTime())) throw HttpError.validation([]);
    const now = Date.now();
    if (startsAt.getTime() < now + 30 * 60 * 1000) {
      throw new HttpError(409, 'CONFLICT', 'Pick a time at least half an hour from now.');
    }
    if (startsAt.getTime() > now + 30 * 24 * 60 * 60 * 1000) {
      throw new HttpError(409, 'CONFLICT', 'Bookings open 30 days ahead.');
    }

    const restaurant = await prisma.restaurant.findUnique({ where: { id: input.restaurantId } });
    if (!restaurant || !restaurant.isActive || restaurant.verificationStatus !== 'VERIFIED') {
      throw HttpError.notFound('That place is not taking bookings.');
    }

    /* The seat check and the booking that uses it have to be one step: two
       students asking for the last table at the same moment must not both get
       it. A lock on this place, held until the transaction ends, makes the
       second request read what the first one wrote. */
    const created = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `tables:${restaurant.id}`);

        const tables = await tx.restaurantTable.findMany({ where: { restaurantId: restaurant.id, isActive: true } });
        const capacity = tables.reduce((sum, table) => sum + table.seats, 0);
        if (capacity === 0) throw new HttpError(409, 'CONFLICT', 'That place has not opened its tables yet.');

        const taken = await tx.reservation.findMany({
          where: {
            restaurantId: restaurant.id,
            status: { in: ['REQUESTED', 'CONFIRMED', 'SEATED'] },
            startsAt: { gte: new Date(startsAt.getTime() - SITTING_MS), lte: new Date(startsAt.getTime() + SITTING_MS) },
          },
          select: { partySize: true, tableId: true },
        });
        /* A booking has to land inside the shop's opening hours. A shop that
           has not written its hours yet is not blocked by this. */
        const hours = await tx.openingHours.findMany({ where: { restaurantId: restaurant.id } });
        if (hours.length > 0) {
          const sitting = cairoSitting(startsAt);
          const today = hours.find((row) => row.day === sitting.day);
          const open =
            today && !today.isClosed
              ? today.closesMinute > today.opensMinute
                ? sitting.minute >= today.opensMinute && sitting.minute < today.closesMinute
                : sitting.minute >= today.opensMinute || sitting.minute < today.closesMinute
              : false;
          if (!open) {
            throw new HttpError(409, 'CONFLICT', 'That place is closed at that time.', {
              hours: hours.map(({ day, opensMinute, closesMinute, isClosed }) => ({ day, opensMinute, closesMinute, isClosed })),
            });
          }
        }

        const booked = taken.reduce((sum, row) => sum + row.partySize, 0);
        if (booked + input.partySize > capacity) {
          throw new HttpError(409, 'CONFLICT', 'That time is full. Try a little earlier or later.');
        }
        const usedTables = new Set(taken.map((row) => row.tableId).filter(Boolean) as string[]);
        const freeTable =
          tables.find((table) => !usedTables.has(table.id) && table.seats >= input.partySize) ?? null;
        /* No free table means no table: the booking used to be created with
           `tableId: null`, and the table it was really going to use stayed
           "free" for the next party — one ten-seat table could be promised to a
           party of six and a party of four at the same sitting (review,
           21 Dec 2026). The capacity check above is not enough on its own
           because it counts seats, not tables. */
        if (!freeTable) {
          throw new HttpError(409, 'CONFLICT', 'No table is free for that many at that time. Try another time or a smaller party.');
        }

        const existing = await tx.reservation.findFirst({
          where: {
            restaurantId: restaurant.id,
            studentId,
            status: { in: ['REQUESTED', 'CONFIRMED'] },
            startsAt: { gte: new Date(startsAt.getTime() - SITTING_MS), lte: new Date(startsAt.getTime() + SITTING_MS) },
          },
        });
        if (existing) {
          throw new HttpError(409, 'CONFLICT', 'You already have a booking at that time.', { reference: existing.reference });
        }

        const row = await tx.reservation.create({
          data: {
        preview: Boolean(req.auth!.previewRole),
            reference: reference('T'),
            restaurantId: restaurant.id,
            tableId: freeTable.id,
            studentId,
            startsAt,
            partySize: input.partySize,
            contactPhone: input.contactPhone,
            note: input.note ?? null,
          },
        });
        await tx.reservationStatusEvent.create({
          data: { reservationId: row.id, toStatus: 'REQUESTED', actorId: studentId },
        });
        await notify(
          tx as unknown as PrismaClient,
          restaurant.ownerId,
          'OFFER',
          ['حجز ترابيزة جديد', `حجز لـ ${input.partySize} أفراد في «${restaurant.name}».`],
          ['New table booking', `A booking for ${input.partySize} at "${restaurant.name}".`],
          { reservationId: row.id },
        );
        return { reservation: row, table: freeTable };
      },
      { timeout: 15_000 },
    );
    const reservation = created.reservation;
    const freeTable = created.table;

    sendData(
      res,
      {
        reservation: {
          id: reservation.id,
          reference: reservation.reference,
          status: reservation.status,
          startsAt: reservation.startsAt,
          partySize: reservation.partySize,
          table: freeTable?.label ?? null,
        },
      },
      201,
    );
  }),
);

bookingRouter.get(
  '/me/reservations',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const rows = await prisma.reservation.findMany({
      where: { studentId: req.auth!.userId },
      orderBy: { startsAt: 'desc' },
      take: 20,
      include: { restaurant: true, table: true },
    });
    res.setHeader('cache-control', 'no-store');
    sendData(res, {
      reservations: rows.map((row) => ({
        id: row.id,
        reference: row.reference,
        status: row.status,
        startsAt: row.startsAt,
        partySize: row.partySize,
        table: row.table?.label ?? null,
        restaurant: row.restaurant.name,
        area: row.restaurant.area,
      })),
    });
  }),
);

bookingRouter.post(
  '/me/reservations/:id/cancel',
  requireAuth,
  requireRole('STUDENT'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const row = await prisma.reservation.findFirst({
      where: { id: String(req.params.id), studentId: req.auth!.userId },
    });
    if (!row) throw HttpError.notFound('That booking does not exist.');
    if (!['REQUESTED', 'CONFIRMED'].includes(row.status)) {
      throw new HttpError(409, 'CONFLICT', 'This booking can no longer be cancelled.', { status: row.status });
    }
    if (row.startsAt.getTime() - Date.now() < 2 * 60 * 60 * 1000) {
      throw new HttpError(409, 'CONFLICT', 'Cancelling inside two hours needs a call to the place.');
    }
    await prisma.$transaction([
      prisma.reservation.update({
        where: { id: row.id },
        data: { status: 'CANCELLED_BY_STUDENT', decidedAt: new Date() },
      }),
      prisma.reservationStatusEvent.create({
        data: { reservationId: row.id, fromStatus: row.status, toStatus: 'CANCELLED_BY_STUDENT', actorId: req.auth!.userId },
      }),
    ]);
    sendData(res, { reservation: { id: row.id, status: 'CANCELLED_BY_STUDENT' } });
  }),
);
