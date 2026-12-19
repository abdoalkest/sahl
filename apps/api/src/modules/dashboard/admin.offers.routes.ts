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


/** A published food offer must say how many there are, how long it takes, and how it is handed over. */
export function checkOperating(status: string, input: { quantityAvailable?: number | null; preparationMinutes?: number | null; pickupEnabled?: boolean; deliveryEnabled?: boolean }) {
  if (status === 'DRAFT' || status === 'REJECTED') return;
  const missing: string[] = [];
  if (input.quantityAvailable === null || input.quantityAvailable === undefined) missing.push('quantityAvailable');
  if (input.preparationMinutes === null || input.preparationMinutes === undefined) missing.push('preparationMinutes');
  if (!input.pickupEnabled && !input.deliveryEnabled) missing.push('pickupEnabled|deliveryEnabled');
  if (missing.length > 0) {
    throw new HttpError(409, 'CONFLICT', `This offer needs ${missing.join(', ')} before it can be published.`);
  }
}

export const offerInput = z.object({
  restaurantId: z.string().trim().min(1),
  title: z.string().trim().min(3).max(120),
  titleEn: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().min(3).max(1000),
  descriptionEn: z.string().trim().max(1000).optional().nullable(),
  price: money.optional().nullable(),
  originalPrice: money.optional().nullable(),
  discountType: z.enum(['NONE', 'PERCENTAGE', 'FIXED_AMOUNT']).default('NONE'),
  discountValue: money.optional().nullable(),
  startsAt: z.string().datetime().or(z.string().min(10)),
  endsAt: z.string().datetime().or(z.string().min(10)),
  imageUrl: z.string().trim().url().max(500).optional().nullable(),
  quantityAvailable: z.number().int().min(0).max(100000).optional().nullable(),
  preparationMinutes: z.number().int().min(1).max(600).optional().nullable(),
  deliveryFee: money.optional().nullable(),
  pickupEnabled: z.boolean().optional(),
  deliveryEnabled: z.boolean().optional(),
  status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED']).default('APPROVED'),
});

export const offerPatch = offerInput.partial();

export type OfferRow = {
  id: string;
  title: string;
  titleEn: string | null;
  description: string;
  price: unknown;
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
          id: true, title: true, titleEn: true, description: true, price: true,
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
    if (new Date(input.endsAt) <= new Date(input.startsAt)) {
      throw new HttpError(409, 'CONFLICT', 'An offer has to end after it starts.');
    }

    checkOperating(input.status, input);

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
          price: input.price ? input.price : null,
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
          id: true, title: true, titleEn: true, description: true, price: true,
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

    const startsAt = input.startsAt ? new Date(input.startsAt) : existing.startsAt;
    const endsAt = input.endsAt ? new Date(input.endsAt) : existing.endsAt;
    if (endsAt <= startsAt) throw new HttpError(409, 'CONFLICT', 'An offer has to end after it starts.');

    checkOperating(input.status ?? existing.status, {
      quantityAvailable: input.quantityAvailable === undefined ? existing.quantityAvailable : input.quantityAvailable,
      preparationMinutes: input.preparationMinutes === undefined ? existing.preparationMinutes : input.preparationMinutes,
      pickupEnabled: input.pickupEnabled ?? existing.pickupEnabled,
      deliveryEnabled: input.deliveryEnabled ?? existing.deliveryEnabled,
    });

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.offer.update({
        where: { id: existing.id },
        data: {
          title: input.title ?? existing.title,
          titleEn: input.titleEn === undefined ? existing.titleEn : input.titleEn,
          description: input.description ?? existing.description,
          descriptionEn: input.descriptionEn === undefined ? existing.descriptionEn : input.descriptionEn,
          price: input.price === undefined ? existing.price : input.price || null,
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
        },
        select: {
          id: true, title: true, titleEn: true, description: true, price: true,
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
