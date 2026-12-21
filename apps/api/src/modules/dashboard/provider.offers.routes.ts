import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole, requireApprovedProvider } from '../../middleware/auth.js';
import { assertOwnImageUrls } from '../provider/images.routes.js';
import { offerInput, offerPatch, shape } from './admin.offers.routes.js';
import { checkOperating } from './admin.offers.routes.js';

/**
 * The restaurant's own desk for its offers. The restaurant is never taken from
 * the request: it comes from the account, so one owner can never write into
 * another shop. The admin path stays separate because there the shop is chosen
 * on purpose.
 */
export const providerOffersRouter = Router();

/* The guard sits on this router's own paths, not on the whole /provider prefix:
   a use() here would answer for every later /provider route and shut a property
   owner out of their own screens. */
providerOffersRouter.use('/offers', requireAuth, requireRole('RESTAURANT_OWNER'));
providerOffersRouter.use('/restaurant', requireAuth, requireRole('RESTAURANT_OWNER'));

const ownInput = offerInput.extend({ restaurantId: z.string().optional() });
const ownPatch = offerPatch.extend({ restaurantId: z.string().optional() });

/**
 * Which shop this request is about.
 *
 * An owner can hold more than one shop, so "his shop" is not a fact: the request
 * names it, and the name is checked against the shops he actually owns. Without
 * a name the desk opens his first shop, which keeps every existing screen
 * working while the switcher is added.
 */
async function ownRestaurant(userId: string, requestedId?: string | null) {
  const prisma = getPrisma();
  if (!prisma) throw HttpError.databaseNotConfigured();
  if (requestedId) {
    const named = await prisma.restaurant.findFirst({ where: { id: requestedId, ownerId: userId } });
    /* Someone else's shop answers exactly like a shop that does not exist: the
       caller learns nothing about ids it does not own. */
    if (!named) throw HttpError.notFound('That shop does not exist.');
    return { prisma, restaurant: named };
  }
  const restaurant = await prisma.restaurant.findFirst({ where: { ownerId: userId }, orderBy: { createdAt: 'asc' } });
  if (!restaurant) throw HttpError.notFound('That account has no restaurant.');
  return { prisma, restaurant };
}

/** The shop a request names, from the query string or from its own body. */
function namedShop(req: { query: unknown; body: unknown }): string | null {
  const fromQuery = (req.query as Record<string, unknown> | undefined)?.restaurantId;
  const fromBody = (req.body as Record<string, unknown> | undefined)?.restaurantId;
  const value = typeof fromQuery === 'string' ? fromQuery : typeof fromBody === 'string' ? fromBody : null;
  return value && value.trim().length > 0 ? value.trim() : null;
}

/* The owner's shops, so the desk can offer a switch instead of guessing. */
providerOffersRouter.get(
  '/restaurants',
  /* The router-level guards cover /offers and /restaurant; this path sits
     beside them and needs its own, or a request with no session reached the
     handler and answered 500. */
  requireAuth,
  requireRole('RESTAURANT_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const shops = await prisma.restaurant.findMany({
      where: { ownerId: req.auth!.userId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, logoUrl: true, verificationStatus: true, isActive: true },
    });
    sendData(res, { restaurants: shops });
  }),
);

providerOffersRouter.get(
  '/offers',
  asyncHandler(async (req, res) => {
    const { prisma, restaurant } = await ownRestaurant(req.auth!.userId, namedShop(req));
    const offers = await prisma.offer.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, title: true, titleEn: true, description: true, price: true,
        discountType: true, discountValue: true, startsAt: true, endsAt: true,
        status: true, imageUrl: true, restaurant: { select: { id: true, name: true } },
      },
    });
    sendData(res, { offers: offers.map(shape), restaurant: { id: restaurant.id, name: restaurant.name } });
  }),
);

providerOffersRouter.post(
  '/offers',
  requireApprovedProvider,
  asyncHandler(async (req, res) => {
    const parsed = ownInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const { prisma, restaurant } = await ownRestaurant(req.auth!.userId, namedShop(req));
    const input = parsed.data;

    if (input.discountType !== 'NONE' && !input.discountValue) {
      throw new HttpError(409, 'CONFLICT', 'A discount needs a value.');
    }
    if (new Date(input.endsAt) <= new Date(input.startsAt)) {
      throw new HttpError(409, 'CONFLICT', 'An offer has to end after it starts.');
    }
    /* A shop's own offer waits for the platform to look at it. */
    const status = input.status === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL';

    checkOperating(status, input);

    await assertOwnImageUrls(prisma, req.auth!.userId, [input.imageUrl]);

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
          status,
          submittedAt: status === 'DRAFT' ? null : new Date(),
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
          action: 'OFFER_SUBMITTED',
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

providerOffersRouter.patch(
  '/offers/:offerId',
  asyncHandler(async (req, res) => {
    const parsed = ownPatch.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const { prisma, restaurant } = await ownRestaurant(req.auth!.userId, namedShop(req));
    const input = parsed.data;

    const existing = await prisma.offer.findFirst({
      where: { id: String(req.params.offerId), restaurantId: restaurant.id },
    });
    if (!existing) throw HttpError.notFound('That offer does not exist.');

    const startsAt = input.startsAt ? new Date(input.startsAt) : existing.startsAt;
    const endsAt = input.endsAt ? new Date(input.endsAt) : existing.endsAt;
    if (endsAt <= startsAt) throw new HttpError(409, 'CONFLICT', 'An offer has to end after it starts.');

    await assertOwnImageUrls(prisma, req.auth!.userId, [input.imageUrl]);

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
          status: input.status === 'DRAFT' ? 'DRAFT' : existing.status,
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
          action: 'OFFER_EDITED_BY_SHOP',
          entityType: 'Offer',
          entityId: row.id,
          before: { title: existing.title, discountValue: existing.discountValue === null ? null : String(existing.discountValue) },
          after: { title: row.title, discountValue: row.discountValue === null ? null : String(row.discountValue) },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return row;
    });

    sendData(res, { offer: shape(updated) });
  }),
);

providerOffersRouter.delete(
  '/offers/:offerId',
  asyncHandler(async (req, res) => {
    const { prisma, restaurant } = await ownRestaurant(req.auth!.userId, namedShop(req));
    const existing = await prisma.offer.findFirst({
      where: { id: String(req.params.offerId), restaurantId: restaurant.id },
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
          action: 'OFFER_DELETED_BY_SHOP',
          entityType: 'Offer',
          entityId: existing.id,
          before: { title: existing.title, status: existing.status },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      await tx.offer.delete({ where: { id: existing.id } });
    });
    sendData(res, { deleted: true, id: existing.id });
  }),
);

/**
 * The tables a shop actually has. Capacity used to be whatever the seed left;
 * from here it is what the owner says, and the booking check reads these rows.
 */
providerOffersRouter.get(
  '/restaurant/tables',
  asyncHandler(async (req, res) => {
    const { prisma, restaurant } = await ownRestaurant(req.auth!.userId, namedShop(req));
    const tables = await prisma.restaurantTable.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: [{ createdAt: 'asc' }],
      select: { id: true, label: true, seats: true, isActive: true },
    });
    sendData(res, {
      tables,
      seats: tables.filter((table) => table.isActive).reduce((sum, table) => sum + table.seats, 0),
    });
  }),
);

const tablesInput = z.object({
  tables: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(40),
        seats: z.coerce.number().int().min(1).max(20),
        isActive: z.boolean().optional(),
      }),
    )
    .max(40),
});

providerOffersRouter.put(
  '/restaurant/tables',
  asyncHandler(async (req, res) => {
    const parsed = tablesInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const labels = parsed.data.tables.map((table) => table.label);
    if (new Set(labels).size !== labels.length) {
      throw new HttpError(409, 'CONFLICT', 'Two tables cannot have the same name.');
    }
    const { prisma, restaurant } = await ownRestaurant(req.auth!.userId, namedShop(req));
    const existing = await prisma.restaurantTable.findMany({
      where: { restaurantId: restaurant.id },
      select: { id: true, label: true, _count: { select: { reservations: true } } },
    });
    const saved = await prisma.$transaction(async (tx) => {
      for (const table of parsed.data.tables) {
        await tx.restaurantTable.upsert({
          where: { restaurantId_label: { restaurantId: restaurant.id, label: table.label } },
          update: { seats: table.seats, isActive: table.isActive ?? true },
          create: { restaurantId: restaurant.id, label: table.label, seats: table.seats, isActive: table.isActive ?? true },
        });
      }
      /* A table that is gone from the list keeps its row while a booking still
         points at it, so a past booking never loses the table it sat at. */
      const kept = new Set(labels);
      for (const table of existing) {
        if (kept.has(table.label)) continue;
        if (table._count.reservations > 0) {
          await tx.restaurantTable.update({ where: { id: table.id }, data: { isActive: false } });
        } else {
          await tx.restaurantTable.delete({ where: { id: table.id } });
        }
      }
      return tx.restaurantTable.findMany({
        where: { restaurantId: restaurant.id },
        orderBy: [{ createdAt: 'asc' }],
        select: { id: true, label: true, seats: true, isActive: true },
      });
    });
    sendData(res, {
      tables: saved,
      seats: saved.filter((table) => table.isActive).reduce((sum, table) => sum + table.seats, 0),
    });
  }),
);

/**
 * The shop's own face: its logo. The offer card falls back to it when the offer
 * itself has no photograph, so a shop with a mark is never a blank tile.
 */
providerOffersRouter.get(
  '/restaurant',
  asyncHandler(async (req, res) => {
    const { prisma, restaurant } = await ownRestaurant(req.auth!.userId, namedShop(req));
    const row = await prisma.restaurant.findUniqueOrThrow({
      where: { id: restaurant.id },
      select: { id: true, name: true, logoUrl: true, coverImageUrl: true, businessType: true },
    });
    sendData(res, { restaurant: row });
  }),
);

providerOffersRouter.patch(
  '/restaurant',
  asyncHandler(async (req, res) => {
    const parsed = z.object({
      logoUrl: z.string().trim().url().max(500).nullable().optional(),
      coverImageUrl: z.string().trim().url().max(500).nullable().optional(),
    }).safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const { prisma, restaurant } = await ownRestaurant(req.auth!.userId, namedShop(req));
    const before = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { logoUrl: true, coverImageUrl: true } });
    await assertOwnImageUrls(prisma, req.auth!.userId, [parsed.data.logoUrl, parsed.data.coverImageUrl]);
    const row = await prisma.$transaction(async (tx) => {
      const updated = await tx.restaurant.update({
        where: { id: restaurant.id },
        data: {
          logoUrl: parsed.data.logoUrl === undefined ? before.logoUrl : parsed.data.logoUrl,
          coverImageUrl: parsed.data.coverImageUrl === undefined ? before.coverImageUrl : parsed.data.coverImageUrl,
        },
        select: { id: true, name: true, logoUrl: true, coverImageUrl: true, businessType: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'RESTAURANT_PROFILE_UPDATED',
          entityType: 'Restaurant',
          entityId: restaurant.id,
          before,
          after: { logoUrl: updated.logoUrl, coverImageUrl: updated.coverImageUrl },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return updated;
    });
    sendData(res, { restaurant: row });
  }),
);
