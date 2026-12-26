import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import type { PrismaClient } from '@prisma/client';
import { idempotent } from '../../lib/idempotency.js';
import { notifyUser } from '../../lib/notify.js';
import { creditWallet } from '../../lib/wallet.js';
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
/* Ids are cuids or slugs. The slug form is what the demo catalogue uses
   (`demo-flat-club`), and a hyphen-free rule refused every request on a demo
   listing with a bare «Invalid request» (review, 22 Dec 2026). */
const id = z.string().trim().regex(/^[a-z0-9][a-z0-9-]{7,39}$/i);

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
  requireRole('STUDENT', 'ADMIN'),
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
          /* The code the driver checks at the door: six characters, read out
             loud, and never the booking reference (owner, 23 Dec 2026). */
          boardingCode: randomBytes(3).toString('hex').toUpperCase(),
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
  /* The time the owner opened, chosen from the list they published. A free
     time is still accepted for an older page, but the slot is the real one. */
  viewingSlotId: z.string().trim().max(64).optional(),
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
  .refine((value) => value.kind !== 'VIEWING' || Boolean(value.viewingAt) || Boolean(value.viewingSlotId), {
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
  requireRole('STUDENT', 'ADMIN'),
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

    /* A slot is booked, not suggested: it has to be open, in the future and on
       this listing, and it is taken in the same transaction that creates the
       request, so two students cannot take the same time (owner, 23 Dec 2026). */
    const slot = input.kind === 'VIEWING' && input.viewingSlotId
      ? await prisma.viewingSlot.findFirst({
          where: { id: input.viewingSlotId, propertyId: property.id, status: 'OPEN', startsAt: { gt: new Date() } },
        })
      : null;
    if (input.kind === 'VIEWING' && input.viewingSlotId && !slot) {
      throw new HttpError(409, 'CONFLICT', 'That time was just taken. Pick another one.');
    }
    const request = await prisma.$transaction(async (tx) => {
      if (slot) {
        const taken = await tx.viewingSlot.updateMany({ where: { id: slot.id, status: 'OPEN' }, data: { status: 'BOOKED' } });
        if (taken.count === 0) throw new HttpError(409, 'CONFLICT', 'That time was just taken. Pick another one.');
      }
      const created = await tx.housingRequest.create({
        data: {
        preview: Boolean(req.auth!.previewRole),
          reference: reference('H'),
          propertyId: property.id,
          studentId,
          kind: input.kind,
          viewingAt: slot ? slot.startsAt : input.kind === 'VIEWING' && input.viewingAt ? new Date(input.viewingAt) : null,
          viewingSlotId: slot ? slot.id : null,
          message: input.message ?? null,
          contactPhone: input.contactPhone,
          preferredMoveIn: input.preferredMoveIn ? new Date(`${input.preferredMoveIn}T00:00:00Z`) : null,
        },
      });
      await tx.housingRequestStatusEvent.create({
        data: { requestId: created.id, toStatus: 'SUBMITTED', actorId: studentId },
      });
      /* A request opens the conversation. Before this, the only way to start a
         thread was to find the chat box under the listing, so a student who
         asked to rent had no conversation and the owner's panel stayed empty.
         The student's own message, when he wrote one, is the first line. */
      const thread = await tx.housingThread.upsert({
        where: { propertyId_studentId: { propertyId: property.id, studentId } },
        update: { lastMessageAt: new Date() },
        create: { propertyId: property.id, studentId, ownerUserId: property.ownerProfile.userId },
      });
      if (input.message && input.message.trim().length > 0) {
        await tx.housingMessage.create({
          data: { threadId: thread.id, senderId: studentId, body: input.message.trim() },
        });
      }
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
    /* A coupon the desk wrote: the code is checked on the server and the amount
       it takes off is computed here, never taken from the page (owner, 23 Dec
       2026). */
    couponCode: z.string().trim().max(24).optional(),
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

/**
 * The coupon a code names, or a refusal that says why.
 *
 * One function for the till and for the "check this code" button, so the number
 * a student is shown before paying is the number the order is written with
 * (owner, 23 Dec 2026).
 */
async function usableCoupon(prisma: PrismaClient, rawCode: string, subtotalCents: number, studentId?: string) {
  const code = rawCode.trim().toUpperCase();
  const row = await prisma.coupon.findUnique({ where: { code } });
  if (!row || !row.active) throw new HttpError(422, 'VALIDATION_ERROR', 'That coupon is not valid.', { couponCode: code });
  const now = new Date();
  if (row.startsAt && row.startsAt > now) throw new HttpError(422, 'VALIDATION_ERROR', 'That coupon has not started yet.', { couponCode: code });
  if (row.expiresAt && row.expiresAt <= now) throw new HttpError(422, 'VALIDATION_ERROR', 'That coupon has expired.', { couponCode: code });
  if (row.maxUses !== null && row.usedCount >= row.maxUses) throw new HttpError(422, 'VALIDATION_ERROR', 'That coupon has been used up.', { couponCode: code });
  if (row.minSubtotal !== null && subtotalCents < Math.round(Number(row.minSubtotal) * 100)) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'That coupon needs a bigger order.', { couponCode: code, minSubtotal: row.minSubtotal.toFixed(2) });
  }
  /* A code is one per student, always: the ceiling on the code as a whole is a
     second limit, not the only one (review, 23 Dec 2026). */
  if (studentId) {
    const used = await prisma.couponUse.findUnique({
      where: { couponId_studentId: { couponId: row.id, studentId } },
      select: { id: true },
    });
    if (used) throw new HttpError(422, 'VALIDATION_ERROR', 'You have already used this code.', { couponCode: code });
  }
  return row;
}

bookingRouter.post(
  '/me/orders',
  requireAuth,
  requireVerified,
  requireRole('STUDENT', 'ADMIN'),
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
    /* A shop row with no owner is a shop nobody cooks for: the order would sit
       in a board that does not exist (owner, 25 Dec 2026). */
    if (!offer.restaurant.owner) {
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
    /* A coupon takes its percentage off the food, never off the delivery, and
       never below zero. */
    const coupon = input.couponCode ? await usableCoupon(prisma, input.couponCode, subtotal, studentId) : null;
    const discount = coupon ? Math.min(subtotal, Math.round((subtotal * coupon.percent) / 100)) : 0;
    const total = subtotal + deliveryFee - discount;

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
      if (coupon) {
        /* The ceiling is spent in the same conditional update that checks it, so
           two orders arriving together cannot both take the last use. */
        const spent = await tx.coupon.updateMany({
          where: {
            id: coupon.id,
            active: true,
            ...(coupon.maxUses === null ? {} : { usedCount: { lt: coupon.maxUses } }),
          },
          data: { usedCount: { increment: 1 } },
        });
        if (spent.count === 0) throw new HttpError(409, 'CONFLICT', 'That coupon has just been used up.');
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
          couponCode: coupon?.code ?? null,
          discountAmount: discount > 0 ? money(discount) : null,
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
      /* The student's use of the code is written with the order: a unique row
         per (coupon, student) is what makes "once per person" true under two
         taps at once. */
      if (coupon) {
        try {
          await tx.couponUse.create({ data: { couponId: coupon.id, studentId, orderId: created.id } });
        } catch {
          throw new HttpError(422, 'VALIDATION_ERROR', 'You have already used this code.', { couponCode: coupon.code });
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

/**
 * The student's balance and what moved it.
 *
 * A refund that only changes a booking status leaves the student asking where
 * the money went. This is the answer, line by line (owner, 25 Dec 2026).
 */
bookingRouter.get(
  '/me/wallet',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const [entries, sum] = await Promise.all([
      prisma.walletEntry.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.walletEntry.aggregate({ where: { userId }, _sum: { amount: true } }),
    ]);
    sendData(res, {
      balance: sum._sum.amount ?? 0,
      currency: 'EGP',
      entries: entries.map((entry) => ({
        id: entry.id,
        amount: entry.amount,
        reason: entry.reason,
        reference: entry.reference,
        note: entry.noteAr,
        noteEn: entry.noteEn,
        createdAt: entry.createdAt.toISOString(),
      })),
    });
  }),
);

bookingRouter.get(
  '/me/activity',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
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
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;
    const booking = await prisma.rideBooking.findFirst({ where: { id: String(req.params.id), studentId } });
    if (!booking) throw HttpError.notFound('That booking does not exist.');
    /* The student's own seat, until the ride leaves. A plan changes the night
       before, and the desk cannot make that a phone call to the driver: the
       seat goes back on sale, the driver is told, and any money paid comes back
       as balance (owner, 25 Dec 2026). After departure it is no longer a
       cancellation, it is a no-show. */
    const tripRow = await prisma.rideTrip.findUnique({
      where: { id: booking.tripId },
      select: { departAt: true, driverProfile: { select: { userId: true } } },
    });
    if (!tripRow || tripRow.departAt.getTime() <= Date.now()) {
      throw new HttpError(409, 'CONFLICT', 'This ride has already left; it can no longer be cancelled.');
    }
    assertTransition('RIDE_BOOKING', booking.status, 'CANCELLED_BY_STUDENT', 'This booking can no longer be cancelled.');
    /* An accepted seat is claimed, so cancelling it has to put it back. */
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
      /* The money follows the booking: a cancelled seat leaves no payment
         waiting for ever (review, 22 Dec 2026). */
      await tx.payment.updateMany({
        where: { rideBookingId: booking.id, status: { in: ['PENDING', 'AUTHORIZED'] } },
        data: { status: 'CANCELLED' },
      });
      /* Money already taken for this seat comes back as balance, on a line that
         names the booking it came from. */
      const paid = await tx.payment.findMany({
        where: { rideBookingId: booking.id, status: 'PAID' },
        select: { id: true, amount: true, refundedAmount: true },
      });
      for (const payment of paid) {
        const back = Number(payment.amount) - Number(payment.refundedAmount);
        if (back <= 0) continue;
        await creditWallet(tx as unknown as PrismaClient, {
          userId: studentId,
          amount: Math.round(back * 100),
          reason: 'RIDE_CANCEL',
          refId: booking.id,
          reference: booking.reference,
          noteAr: `إلغاء حجز ${booking.reference}`,
          noteEn: `Cancelled booking ${booking.reference}`,
        });
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'REFUNDED', refundedAmount: payment.amount } });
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
  requireRole('STUDENT', 'ADMIN'),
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

/* The owner said yes; the student says yes back, and only then is the place
   held. Two people agreeing is the difference between "accepted" and "mine"
   (owner, 23 Dec 2026). */
bookingRouter.post(
  '/me/housing-requests/:id/confirm',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;
    const request = await prisma.housingRequest.findFirst({
      where: { id: String(req.params.id), studentId },
      include: { property: { include: { ownerProfile: true } } },
    });
    if (!request) throw HttpError.notFound('That request does not exist.');
    assertTransition('HOUSING_REQUEST', request.status, 'CONFIRMED', 'That request is not waiting for your confirmation.');
    await prisma.$transaction(async (tx) => {
      const moved = await tx.housingRequest.updateMany({
        where: { id: request.id, status: request.status },
        data: { status: 'CONFIRMED', decidedAt: new Date() },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That request moved a moment ago.');
      await tx.housingRequestStatusEvent.create({
        data: { requestId: request.id, fromStatus: request.status, toStatus: 'CONFIRMED', actorId: studentId },
      });
      await notifyUser(
        tx as unknown as PrismaClient,
        request.property.ownerProfile.userId,
        'HOUSING',
        ['الطالب أكّد الحجز', `الطلب ${request.reference} اتأكد من الطالب — الوحدة بقت محجوزة.`],
        ['The student confirmed', `Request ${request.reference} is confirmed by the student; the unit is held.`],
        { requestId: request.id, reference: request.reference, status: 'CONFIRMED' },
      );
    });
    sendData(res, { request: { id: request.id, status: 'CONFIRMED' } });
  }),
);

/**
 * The same order again, priced today.
 *
 * A student who liked his lunch should not rebuild it item by item: the old
 * order is read, every line is checked against the menu as it stands now
 * (approved, inside its window, enough stock, kitchen open), and a new order is
 * written at today's prices. Nothing about the old order is changed (owner, 23
 * Dec 2026).
 */
bookingRouter.post(
  '/me/orders/:id/reorder',
  requireAuth,
  requireVerified,
  requireRole('STUDENT', 'ADMIN'),
  idempotent('FOOD_ORDER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;
    const source = await prisma.order.findFirst({
      where: { id: String(req.params.id), studentId },
      include: { items: true },
    });
    if (!source) throw HttpError.notFound('That order does not exist.');
    if (source.items.length === 0) throw new HttpError(409, 'CONFLICT', 'That order has nothing to repeat.');

    const offers = await prisma.offer.findMany({
      where: { id: { in: source.items.map((item) => item.offerId) } },
      include: { restaurant: { include: { owner: { select: { status: true, deletedAt: true } } } } },
    });
    const byId = new Map(offers.map((offer) => [offer.id, offer]));
    const now = Date.now();
    let subtotal = 0;
    let deliveryFee = 0;
    const lines: Array<{ offerId: string; title: string; unit: number; quantity: number; lineTotal: number }> = [];
    for (const item of source.items) {
      const offer = byId.get(item.offerId);
      if (!offer || offer.status !== 'APPROVED' || offer.approvedAt === null) {
        throw new HttpError(409, 'CONFLICT', 'One of the items is no longer on the menu.', { item: item.titleSnapshot });
      }
      if (!offer.restaurant || !offer.restaurant.isActive || offer.restaurant.verificationStatus !== 'VERIFIED') {
        throw new HttpError(409, 'CONFLICT', 'That kitchen is not taking orders right now.', { item: offer.title });
      }
      if (offer.restaurant.owner.status !== 'ACTIVE' || offer.restaurant.owner.deletedAt !== null) {
        throw new HttpError(409, 'CONFLICT', 'That kitchen is not taking orders right now.', { item: offer.title });
      }
      if (offer.startsAt.getTime() > now) throw new HttpError(409, 'CONFLICT', 'One of the items has not started yet.', { item: offer.title });
      if (offer.endsAt.getTime() <= now) throw new HttpError(409, 'CONFLICT', 'One of the items has ended.', { item: offer.title });
      if (offer.price === null || Number(offer.price) <= 0) throw new HttpError(409, 'CONFLICT', 'One of the items has no price yet.', { item: offer.title });
      if (offer.quantityAvailable !== null && offer.quantityAvailable < item.quantity) {
        throw new HttpError(409, 'CONFLICT', 'There is not enough of one of the items.', { item: offer.title });
      }
      const unit = cents(offer.price);
      const lineTotal = unit * item.quantity;
      subtotal += lineTotal;
      if (source.fulfillmentType === 'DELIVERY') deliveryFee = Math.max(deliveryFee, cents(offer.deliveryFee));
      lines.push({ offerId: offer.id, title: offer.title, unit, quantity: item.quantity, lineTotal });
    }
    const total = subtotal + deliveryFee;

    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          preview: Boolean(req.auth!.previewRole),
          reference: reference('O'),
          restaurantId: source.restaurantId,
          studentId,
          fulfillmentType: source.fulfillmentType,
          deliveryAddressId: source.deliveryAddressId,
          subtotal: money(subtotal),
          deliveryFee: money(deliveryFee),
          total: money(total),
          note: null,
          items: {
            create: lines.map((line) => ({
              offerId: line.offerId,
              titleSnapshot: line.title,
              unitPrice: money(line.unit),
              quantity: line.quantity,
              lineTotal: money(line.lineTotal),
            })),
          },
        },
      });
      for (const line of lines) {
        await tx.offer.update({ where: { id: line.offerId }, data: { quantityAvailable: { decrement: line.quantity } } });
      }
      await tx.orderStatusEvent.create({ data: { orderId: created.id, toStatus: 'NEW', actorId: studentId } });
      await tx.payment.create({
        data: {
          reference: reference('P'),
          orderId: created.id,
          amount: money(total),
          method: source.fulfillmentType === 'DELIVERY' ? 'CASH_ON_DELIVERY' : 'CASH_ON_PICKUP',
          purpose: 'RESTAURANT',
          status: 'PENDING',
        },
      });
      await notifyUser(
        tx as unknown as PrismaClient,
        (await tx.restaurant.findUnique({ where: { id: source.restaurantId }, select: { ownerId: true } }))?.ownerId ?? source.restaurantId,
        'OFFER',
        ['أوردر جديد', `أوردر ${created.reference} جالك من طالب طلب نفس طلبه القديم.`],
        ['New order', `Order ${created.reference} came in as a repeat of an earlier one.`],
        { orderId: created.id, reference: created.reference },
      );
      return created;
    });
    sendData(res, { order: { id: order.id, reference: order.reference, total: money(total), status: 'NEW' } }, 201);
  }),
);

bookingRouter.post(
  '/me/coupons/check',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    /* The subtotal comes from the offer and the quantity, never from the body:
       a number the screen types is a number the screen can get wrong, and the
       student would see one discount and be charged another (review, 23 Dec
       2026). */
    const parsed = parse(
      z.object({
        code: z.string().trim().min(1).max(24),
        offerId: z.string().trim().min(1).max(64).optional(),
        quantity: z.coerce.number().int().min(1).max(20).optional(),
        subtotal: z.coerce.number().min(0).optional(),
      }),
      req.body,
    );
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    let subtotalCents: number;
    if (parsed.offerId) {
      const offer = await prisma.offer.findUnique({ where: { id: parsed.offerId }, select: { price: true, status: true } });
      if (!offer || offer.price === null || Number(offer.price) <= 0 || offer.status !== 'APPROVED') {
        throw new HttpError(422, 'VALIDATION_ERROR', 'That offer cannot be ordered, so there is nothing to discount.');
      }
      subtotalCents = Math.round(Number(offer.price) * 100) * (parsed.quantity ?? 1);
    } else {
      /* Kept for the desk's own screens, which check a code without an order. */
      subtotalCents = Math.round((parsed.subtotal ?? 0) * 100);
    }
    const row = await usableCoupon(prisma, parsed.code, subtotalCents, req.auth!.userId);
    const discount = Math.min(subtotalCents, Math.round((subtotalCents * row.percent) / 100));
    sendData(res, {
      coupon: { code: row.code, percent: row.percent, discount: money(discount), total: money(subtotalCents - discount) },
    });
  }),
);

bookingRouter.post(
  '/me/orders/:id/cancel',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const studentId = req.auth!.userId;
    const order = await prisma.order.findFirst({ where: { id: String(req.params.id), studentId } });
    if (!order) throw HttpError.notFound('That order does not exist.');
    /* The kitchen has already cooked it once the order is accepted, so from
       there the student asks and the kitchen decides; before that, cancelling
       is the student's own call (owner, 22 Dec 2026). */
    /* Accepting is not cooking: until the kitchen marks the order PREPARING the
       student can still walk away on his own, and only from PREPARING on does
       the shop decide (owner, 23 Dec 2026). */
    if (['PREPARING', 'READY', 'OUT_FOR_DELIVERY'].includes(order.status)) {
      const shop = await prisma.restaurant.findUnique({ where: { id: order.restaurantId }, select: { ownerId: true } });
      if (shop) {
        await notifyUser(
          prisma as unknown as PrismaClient,
          shop.ownerId,
          'OFFER',
          ['الطالب عايز يلغي أوردر', `أوردر ${order.reference}: الطالب طلب إلغاء.`],
          ['The student asked to cancel', `Order ${order.reference}: the student asked to cancel.`],
          { orderId: order.id, reference: order.reference, ask: 'cancel' },
        );
      }
      throw new HttpError(409, 'CONFLICT', 'The kitchen already accepted this order. Ask them to cancel it.', { asked: true });
    }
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
      /* A coupon the cancelled order used is given back: the ceiling is a
         number of live orders, not a lifetime punishment (review, 23 Dec 2026). */
      if (order.couponCode) {
        const coupon = await tx.coupon.findUnique({ where: { code: order.couponCode }, select: { id: true } });
        if (coupon) {
          const released = await tx.couponUse.deleteMany({ where: { couponId: coupon.id, orderId: order.id } });
          if (released.count > 0) {
            await tx.coupon.updateMany({
              where: { id: coupon.id, usedCount: { gt: 0 } },
              data: { usedCount: { decrement: 1 } },
            });
          }
        }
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
    const user = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      include: { studentProfile: true },
    });
    if (!user) throw HttpError.notFound('That account does not exist.');
    /* The student's own details live on StudentProfile, so the page that shows
       them reads from there: a profile without a faculty and a city is a name
       and an inbox, not a student (owner, 22 Dec 2026). */
    const student = user.studentProfile;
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
        avatarUrl: student?.avatarUrl ?? user.avatarUrl ?? null,
        university: student?.university ?? null,
        faculty: student?.faculty ?? null,
        academicYear: student?.academicYear ?? null,
        city: student?.city ?? null,
        gender: user.gender ?? null,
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
        university: z.string().trim().max(120).optional(),
        faculty: z.string().trim().max(120).optional(),
        academicYear: z.string().trim().max(40).optional(),
        city: z.string().trim().max(80).optional(),
        /* Optional, and never asked twice: an account without it keeps working
           exactly as it did (owner, 25 Dec 2026). */
        gender: z.enum(['MALE', 'FEMALE']).nullable().optional(),
      }),
      req.body,
    );
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    /* University, faculty and year belong to a student record. A driver sending
       one must not end up with a student row created for them (review,
       22 Dec 2026). */
    const touchesStudent =
      req.auth!.role === 'STUDENT' &&
      (input.university !== undefined || input.faculty !== undefined || input.academicYear !== undefined || input.city !== undefined);
    if (!input.fullName && !input.preferredLocale && !touchesStudent && input.gender === undefined) throw HttpError.validation([]);
    const user = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: {
        ...(input.fullName ? { fullName: input.fullName } : {}),
        ...(input.preferredLocale ? { preferredLocale: input.preferredLocale } : {}),
        ...(input.gender === undefined ? {} : { gender: input.gender }),
      },
    });
    if (touchesStudent) {
      /* The student row is created at registration; upsert covers an account
         that predates it without asking the student to fill anything twice. */
      await prisma.studentProfile.upsert({
        where: { userId: user.id },
        update: {
          ...(input.university !== undefined ? { university: input.university } : {}),
          ...(input.faculty !== undefined ? { faculty: input.faculty } : {}),
          ...(input.academicYear !== undefined ? { academicYear: input.academicYear } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
        },
        create: {
          userId: user.id,
          university: input.university ?? '',
          faculty: input.faculty ?? '',
          academicYear: input.academicYear ?? '',
          studentNumber: '',
          city: input.city ?? null,
        },
      });
    }
    sendData(res, {
      profile: { id: user.id, fullName: user.fullName, preferredLocale: user.preferredLocale },
    });
  }),
);
