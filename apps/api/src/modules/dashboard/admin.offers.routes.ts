import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * Offers are written by the restaurant that runs them, and by the admin when the
 * platform needs to put one up itself. Both paths land here so the rules are in
 * one place: who may touch which offer, what a discount has to look like, and an
 * audit row for every write that says what changed and who changed it.
 */
export const adminOffersRouter = Router();

adminOffersRouter.use(requireAuth, requireRole('ADMIN'));

const money = z.union([z.string(), z.number()]).transform((value) => String(value).trim());

/**
 * A price is a positive decimal with at most two places, and nothing above a
 * million pounds (audit 6.1). An empty price used to slip through and become
 * zero at the till.
 */
const PRICE = /^\d{1,7}(\.\d{1,2})?$/;
const price = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .refine((value) => PRICE.test(value), { message: 'A price is a number like 25 or 25.50.' })
  .refine((value) => Number(value) > 0, { message: 'A price has to be more than zero.' });

/** A fee may be zero, a discount may be zero, but neither may be negative. */
const amount = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .refine((value) => PRICE.test(value), { message: 'An amount is a number like 5 or 5.50.' });


/** A published food offer must say how many there are, how long it takes, and how it is handed over. */
export function checkOperating(status: string, input: { price?: unknown; quantityAvailable?: number | null; preparationMinutes?: number | null; pickupEnabled?: boolean; deliveryEnabled?: boolean }) {
  if (status === 'DRAFT' || status === 'REJECTED') return;
  const missing: string[] = [];
  if (input.price === null || input.price === undefined || Number(input.price) <= 0) missing.push('price');
  if (input.quantityAvailable === null || input.quantityAvailable === undefined) missing.push('quantityAvailable');
  if (input.preparationMinutes === null || input.preparationMinutes === undefined) missing.push('preparationMinutes');
  if (!input.pickupEnabled && !input.deliveryEnabled) missing.push('pickupEnabled|deliveryEnabled');
  if (missing.length > 0) {
    throw new HttpError(409, 'CONFLICT', `This offer needs ${missing.join(', ')} before it can be published.`);
  }
}

/**
 * A discount has to be payable: a percentage stops at 100, and a fixed amount
 * stops at the price it comes off (audit 6.1).
 */
export function assertDiscount(type: string, value: string | null, price: string | null | undefined): void {
  if (type === 'NONE') return;
  if (value === null) throw new HttpError(409, 'CONFLICT', 'A discount needs a value.');
  const discount = Number(value);
  if (!Number.isFinite(discount) || discount <= 0) {
    throw new HttpError(409, 'CONFLICT', 'A discount has to be more than zero.');
  }
  if (type === 'PERCENTAGE' && discount > 100) {
    throw new HttpError(409, 'CONFLICT', 'A percentage discount cannot be more than 100.');
  }
  if (type === 'FIXED_AMOUNT' && price != null && discount > Number(price)) {
    throw new HttpError(409, 'CONFLICT', 'A discount cannot be more than the price.');
  }
}

export const offerInput = z.object({
  restaurantId: z.string().trim().min(1),
  title: z.string().trim().min(3).max(120),
  titleEn: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().min(3).max(1000),
  descriptionEn: z.string().trim().max(1000).optional().nullable(),
  price,
  /* The shop's own "was" price. It is optional and it is the only place a
     struck-through price may come from: nothing derives it from the discount
     (owner, 23 Dec 2026). */
  originalPrice: amount.optional().nullable(),
  discountType: z.enum(['NONE', 'PERCENTAGE', 'FIXED_AMOUNT']).default('NONE'),
  discountValue: amount.optional().nullable(),
  startsAt: z.string().datetime().or(z.string().min(10)),
  endsAt: z.string().datetime().or(z.string().min(10)),
  imageUrl: z.string().trim().url().max(500).optional().nullable(),
  quantityAvailable: z.number().int().min(0).max(100000).optional().nullable(),
  preparationMinutes: z.number().int().min(1).max(600).optional().nullable(),
  deliveryFee: amount.optional().nullable(),
  pickupEnabled: z.boolean().optional(),
  deliveryEnabled: z.boolean().optional(),
  status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED']).default('APPROVED'),
});

export const offerPatch = offerInput.partial();

/** A "was" price is only a saving when it is higher than what is paid now. */
function checkOriginalPrice(original: unknown, price: unknown) {
  if (original === null || original === undefined || original === '') return;
  const before = Number(original);
  const now = Number(price);
  if (!Number.isFinite(before) || before <= 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'The price before the discount has to be a number above zero.');
  }
  if (Number.isFinite(now) && now > 0 && before <= now) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'The price before the discount has to be higher than the price after it.');
  }
}

export type OfferRow = {
  id: string;
  title: string;
  titleEn: string | null;
  description: string;
  price: unknown;
  originalPrice?: unknown;
  discountType: string;
  discountValue: unknown;
  startsAt: Date;
  endsAt: Date;
  status: string;
  imageUrl: string | null;
  restaurant?: { id: string; name: string } | null;
};

export function shape(row: OfferRow) {
  return {
    id: row.id,
    title: row.title,
    titleEn: row.titleEn,
    description: row.description,
    price: row.price === null ? null : String(row.price),
    originalPrice: row.originalPrice === null || row.originalPrice === undefined ? null : String(row.originalPrice),
    discountType: row.discountType,
    discountValue: row.discountValue === null ? null : String(row.discountValue),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    status: row.status,
    imageUrl: row.imageUrl,
    restaurantId: row.restaurant?.id ?? null,
    restaurantName: row.restaurant?.name ?? null,
  };
}

adminOffersRouter.get(
  '/offers',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const [offers, restaurants] = await Promise.all([
      prisma.offer.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true, title: true, titleEn: true, description: true, price: true, originalPrice: true,
          discountType: true, discountValue: true, startsAt: true, endsAt: true,
          status: true, imageUrl: true, restaurant: { select: { id: true, name: true } },
        },
      }),
      prisma.restaurant.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    ]);
    sendData(res, { offers: offers.map(shape), restaurants });
  }),
);

adminOffersRouter.post(
  '/offers',
  asyncHandler(async (req, res) => {
    const parsed = offerInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const input = parsed.data;

    const restaurant = await prisma.restaurant.findUnique({ where: { id: input.restaurantId } });
    if (!restaurant) throw HttpError.notFound('That restaurant does not exist.');
    if (input.discountType !== 'NONE' && !input.discountValue) {
      throw new HttpError(409, 'CONFLICT', 'A discount needs a value.');
    }
    assertDiscount(input.discountType, input.discountValue ?? null, input.price);
    checkOriginalPrice(input.originalPrice, input.price);
    if (new Date(input.endsAt) <= new Date(input.startsAt)) {
      throw new HttpError(409, 'CONFLICT', 'An offer has to end after it starts.');
    }

    /* The row defaults pickup on, so the check has to see the same defaults:
       otherwise every offer created without the flag was refused for a field the
       caller never had to send. */
    checkOperating(input.status, { ...input, pickupEnabled: input.pickupEnabled ?? true, deliveryEnabled: input.deliveryEnabled ?? false });

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.offer.create({
        data: {
          restaurantId: restaurant.id,
          businessType: restaurant.businessType,
          kind: 'FOOD',
          title: input.title,
          titleEn: input.titleEn ?? null,
          description: input.description,
          descriptionEn: input.descriptionEn ?? null,
          price: input.price,
          originalPrice: input.originalPrice ?? null,
          discountType: input.discountType,
          discountValue: input.discountValue ? input.discountValue : null,
          startsAt: new Date(input.startsAt),
          endsAt: new Date(input.endsAt),
          imageUrl: input.imageUrl ?? null,
          quantityAvailable: input.quantityAvailable ?? null,
          preparationMinutes: input.preparationMinutes ?? null,
          deliveryFee: input.deliveryFee ?? null,
          pickupEnabled: input.pickupEnabled ?? true,
          deliveryEnabled: input.deliveryEnabled ?? false,
          status: input.status,
          submittedAt: input.status === 'DRAFT' ? null : new Date(),
          approvedById: input.status === 'APPROVED' ? req.auth!.userId : null,
        },
        select: {
          id: true, title: true, titleEn: true, description: true, price: true, originalPrice: true,
          discountType: true, discountValue: true, startsAt: true, endsAt: true,
          status: true, imageUrl: true, restaurant: { select: { id: true, name: true } },
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'OFFER_CREATED',
          entityType: 'Offer',
          entityId: row.id,
          after: { title: row.title, status: row.status, restaurantId: restaurant.id },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return row;
    });

    sendData(res, { offer: shape(created) }, 201);
  }),
);

adminOffersRouter.patch(
  '/offers/:offerId',
  asyncHandler(async (req, res) => {
    const parsed = offerPatch.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const input = parsed.data;

    const existing = await prisma.offer.findUnique({ where: { id: String(req.params.offerId) } });
    if (!existing) throw HttpError.notFound('That offer does not exist.');
    checkOriginalPrice(
      input.originalPrice === undefined ? existing.originalPrice : input.originalPrice,
      input.price === undefined ? existing.price : input.price,
    );
    assertDiscount(
      input.discountType ?? existing.discountType,
      (input.discountValue === undefined ? (existing.discountValue === null ? null : String(existing.discountValue)) : input.discountValue) ?? null,
      input.price ?? (existing.price === null ? null : String(existing.price)),
    );

    const startsAt = input.startsAt ? new Date(input.startsAt) : existing.startsAt;
    const endsAt = input.endsAt ? new Date(input.endsAt) : existing.endsAt;
    if (endsAt <= startsAt) throw new HttpError(409, 'CONFLICT', 'An offer has to end after it starts.');

    checkOperating(input.status ?? existing.status, {
      ...input,
      /* Every field the check needs, taken from the row when the patch does not
         carry it: approving an offer used to fail because it was not resent. */
      price: input.price ?? (existing.price === null ? null : String(existing.price)),
      quantityAvailable: input.quantityAvailable === undefined ? existing.quantityAvailable : input.quantityAvailable,
      preparationMinutes: input.preparationMinutes === undefined ? existing.preparationMinutes : input.preparationMinutes,
      pickupEnabled: input.pickupEnabled ?? existing.pickupEnabled,
      deliveryEnabled: input.deliveryEnabled ?? existing.deliveryEnabled,
    });

    const updated = await prisma.$transaction(async (tx) => {
      /* Conditional on the status we read: an offer cannot be edited by two
         admins at once and end up half of each. */
      const moved = await tx.offer.updateMany({
        where: { id: existing.id, status: existing.status },
        data: {
          title: input.title ?? existing.title,
          titleEn: input.titleEn === undefined ? existing.titleEn : input.titleEn,
          description: input.description ?? existing.description,
          descriptionEn: input.descriptionEn === undefined ? existing.descriptionEn : input.descriptionEn,
          price: input.price === undefined ? existing.price : input.price,
          originalPrice: input.originalPrice === undefined ? existing.originalPrice : input.originalPrice,
          discountType: input.discountType ?? existing.discountType,
          discountValue: input.discountValue === undefined ? existing.discountValue : input.discountValue || null,
          startsAt,
          endsAt,
          imageUrl: input.imageUrl === undefined ? existing.imageUrl : input.imageUrl,
          quantityAvailable: input.quantityAvailable === undefined ? existing.quantityAvailable : input.quantityAvailable,
          preparationMinutes: input.preparationMinutes === undefined ? existing.preparationMinutes : input.preparationMinutes,
          deliveryFee: input.deliveryFee === undefined ? existing.deliveryFee : input.deliveryFee,
          pickupEnabled: input.pickupEnabled ?? existing.pickupEnabled,
          deliveryEnabled: input.deliveryEnabled ?? existing.deliveryEnabled,
          status: input.status ?? existing.status,
          /* The public side only shows an offer an admin approved and stamped,
             so the stamp is part of approving, not a separate step. */
          ...(input.status === 'APPROVED'
            ? { approvedAt: new Date(), approvedById: req.auth!.userId }
            : {}),
        },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That offer moved a moment ago.');
      const row = await tx.offer.findUniqueOrThrow({
        where: { id: existing.id },
        select: {
          id: true, title: true, titleEn: true, description: true, price: true, originalPrice: true,
          discountType: true, discountValue: true, startsAt: true, endsAt: true,
          status: true, imageUrl: true, restaurant: { select: { id: true, name: true } },
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'OFFER_UPDATED',
          entityType: 'Offer',
          entityId: row.id,
          before: {
            title: existing.title,
            status: existing.status,
            discountType: existing.discountType,
            discountValue: existing.discountValue === null ? null : String(existing.discountValue),
            price: existing.price === null ? null : String(existing.price),
          },
          after: {
            title: row.title,
            status: row.status,
            discountType: row.discountType,
            discountValue: row.discountValue === null ? null : String(row.discountValue),
            price: row.price === null ? null : String(row.price),
          },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return row;
    });

    sendData(res, { offer: shape(updated) });
  }),
);

adminOffersRouter.delete(
  '/offers/:offerId',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const existing = await prisma.offer.findUnique({
      where: { id: String(req.params.offerId) },
      include: { _count: { select: { orderItems: true } } },
    });
    if (!existing) throw HttpError.notFound('That offer does not exist.');
    if (existing._count.orderItems > 0) {
      throw new HttpError(409, 'CONFLICT', 'An offer that already has orders cannot be deleted; suspend it instead.');
    }
    await prisma.$transaction(async (tx) => {
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'OFFER_DELETED',
          entityType: 'Offer',
          entityId: existing.id,
          before: { title: existing.title, status: existing.status, restaurantId: existing.restaurantId },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      await tx.offer.delete({ where: { id: existing.id } });
    });
    sendData(res, { deleted: true, id: existing.id });
  }),
);
