import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * Cafe codes. A student takes a code for a cafe's offer, the cafe types the code
 * in when the student shows up, and the platform records what that redemption
 * would cost the cafe.
 *
 * It is a simulation: no money moves and no payment is connected. The fee is a
 * number the admin sets, and it is copied onto each redemption so raising the
 * fee later never rewrites what already happened.
 *
 * The event that counts is one successful, unique redemption at the cafe that
 * owns the offer. Issuing a code does not count, and showing it does not count.
 */

const FEE_KEY = 'cafe_redemption_fee';
const FEE_DEFAULT = '5.00';
const CODE_DAYS = 7;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode(): string {
  let out = '';
  for (let i = 0; i < 8; i += 1) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

async function feeValue(prisma: NonNullable<ReturnType<typeof getPrisma>>): Promise<string> {
  const row = await prisma.platformSetting.findUnique({ where: { key: FEE_KEY } });
  return row?.value ?? FEE_DEFAULT;
}

function shape(row: {
  id: string; code: string; status: string; issuedAt: Date; expiresAt: Date;
  redeemedAt: Date | null; cancelledAt: Date | null; feeAmount: { toString(): string } | null;
  feeCurrency: string; offer: { id: string; title: string; restaurant: { name: string } | null };
}) {
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    issuedAt: row.issuedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    redeemedAt: row.redeemedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    feeAmount: row.feeAmount?.toString() ?? null,
    feeCurrency: row.feeCurrency,
    offer: { id: row.offer.id, title: row.offer.title, restaurant: row.offer.restaurant?.name ?? null },
  };
}

const SELECT = {
  id: true, code: true, status: true, issuedAt: true, expiresAt: true,
  redeemedAt: true, cancelledAt: true, feeAmount: true, feeCurrency: true,
  offer: { select: { id: true, title: true, restaurant: { select: { name: true } } } },
} as const;

/* ---------------------------------------------------------------- student */

export const cafeStudentRouter = Router();
cafeStudentRouter.use(requireAuth, requireRole('STUDENT'));

cafeStudentRouter.get(
  '/cafe-codes',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const rows = await prisma.cafeCode.findMany({
      where: { studentId: req.auth!.userId },
      orderBy: { issuedAt: 'desc' },
      take: 20,
      select: SELECT,
    });
    sendData(res, { codes: rows.map(shape) });
  }),
);

cafeStudentRouter.post(
  '/cafe-codes',
  asyncHandler(async (req, res) => {
    const parsed = z.object({ offerId: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();

    const offer = await prisma.offer.findFirst({
      where: { id: parsed.data.offerId, status: 'APPROVED' },
      select: { id: true, endsAt: true, restaurantId: true },
    });
    if (!offer) throw HttpError.notFound('That offer is not open.');
    if (offer.endsAt.getTime() <= Date.now()) throw new HttpError(409, 'CONFLICT', 'That offer has ended.');

    const open = await prisma.cafeCode.findFirst({
      where: { studentId: req.auth!.userId, offerId: offer.id, status: 'ISSUED', expiresAt: { gt: new Date() } },
      select: SELECT,
    });
    if (open) {
      sendData(res, { code: shape(open), reused: true });
      return;
    }

    const expiresAt = new Date(Date.now() + CODE_DAYS * 24 * 60 * 60 * 1000);
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.cafeCode.create({
        data: { code: newCode(), offerId: offer.id, studentId: req.auth!.userId, expiresAt },
        select: SELECT,
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'CAFE_CODE_ISSUED',
          entityType: 'CafeCode',
          entityId: row.id,
          after: { offerId: offer.id, expiresAt: expiresAt.toISOString() },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return row;
    });
    sendData(res, { code: shape(created), reused: false }, 201);
  }),
);

cafeStudentRouter.post(
  '/cafe-codes/:codeId/cancel',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const existing = await prisma.cafeCode.findFirst({
      where: { id: String(req.params.codeId), studentId: req.auth!.userId },
      select: { id: true, status: true },
    });
    if (!existing) throw HttpError.notFound('That code is not yours.');
    if (existing.status !== 'ISSUED') {
      throw new HttpError(409, 'CONFLICT', 'Only a code that has not been used can be cancelled.');
    }
    const row = await prisma.$transaction(async (tx) => {
      const updated = await tx.cafeCode.update({
        where: { id: existing.id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
        select: SELECT,
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'CAFE_CODE_CANCELLED',
          entityType: 'CafeCode',
          entityId: updated.id,
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return updated;
    });
    sendData(res, { code: shape(row) });
  }),
);

/* ------------------------------------------------------------------ cafe */

export const cafeProviderRouter = Router();
cafeProviderRouter.use(requireAuth, requireRole('RESTAURANT_OWNER'));

cafeProviderRouter.post(
  '/cafe-codes/redeem',
  asyncHandler(async (req, res) => {
    const parsed = z.object({ code: z.string().trim().min(4).max(12) }).safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();

    const restaurant = await prisma.restaurant.findFirst({
      where: { ownerId: req.auth!.userId },
      select: { id: true },
    });
    if (!restaurant) throw HttpError.notFound('That account has no restaurant.');

    const code = parsed.data.code.toUpperCase();
    const row = await prisma.cafeCode.findFirst({
      where: { code, offer: { restaurantId: restaurant.id } },
      select: { ...SELECT, status: true },
    });
    if (!row) throw HttpError.notFound('That code does not belong to this cafe.');
    if (row.status === 'REDEEMED') throw new HttpError(409, 'CONFLICT', 'That code has already been used.');
    if (row.status === 'CANCELLED') throw new HttpError(409, 'CONFLICT', 'That code was cancelled.');
    if (row.expiresAt.getTime() <= Date.now()) {
      await prisma.cafeCode.update({ where: { id: row.id }, data: { status: 'EXPIRED' } });
      throw new HttpError(409, 'CONFLICT', 'That code has expired.');
    }

    const fee = await feeValue(prisma);
    const updated = await prisma.$transaction(async (tx) => {
      /* The update is conditional so two taps on the same code cannot both win. */
      const moved = await tx.cafeCode.updateMany({
        where: { id: row.id, status: 'ISSUED' },
        data: { status: 'REDEEMED', redeemedAt: new Date(), redeemedById: req.auth!.userId, feeAmount: fee },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That code has already been used.');
      const fresh = await tx.cafeCode.findUniqueOrThrow({ where: { id: row.id }, select: SELECT });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'CAFE_CODE_REDEEMED',
          entityType: 'CafeCode',
          entityId: row.id,
          after: { fee, restaurantId: restaurant.id },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return fresh;
    });
    sendData(res, { code: shape(updated) });
  }),
);

cafeProviderRouter.get(
  '/cafe-codes/redeemed',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const restaurant = await prisma.restaurant.findFirst({
      where: { ownerId: req.auth!.userId },
      select: { id: true },
    });
    if (!restaurant) throw HttpError.notFound('That account has no restaurant.');
    const rows = await prisma.cafeCode.findMany({
      where: { status: 'REDEEMED', offer: { restaurantId: restaurant.id } },
      orderBy: { redeemedAt: 'desc' },
      take: 50,
      select: SELECT,
    });
    sendData(res, {
      redemptions: rows.map(shape),
      totalFee: rows.reduce((sum, row) => sum + Number(row.feeAmount ?? 0), 0).toFixed(2),
    });
  }),
);

/* ----------------------------------------------------------------- admin */

export const cafeAdminRouter = Router();
cafeAdminRouter.use(requireAuth, requireRole('ADMIN'));

cafeAdminRouter.get(
  '/cafe-fee',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    sendData(res, { fee: await feeValue(prisma), currency: 'EGP' });
  }),
);

cafeAdminRouter.patch(
  '/cafe-fee',
  asyncHandler(async (req, res) => {
    const parsed = z.object({ fee: z.string().regex(/^\d{1,4}(\.\d{1,2})?$/) }).safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const before = await feeValue(prisma);
    await prisma.$transaction(async (tx) => {
      await tx.platformSetting.upsert({
        where: { key: FEE_KEY },
        create: { key: FEE_KEY, value: parsed.data.fee, updatedById: req.auth!.userId },
        update: { value: parsed.data.fee, updatedById: req.auth!.userId },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'SETTING_UPDATED',
          entityType: 'PlatformSetting',
          entityId: FEE_KEY,
          before: { fee: before },
          after: { fee: parsed.data.fee },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
    });
    sendData(res, { fee: parsed.data.fee, currency: 'EGP' });
  }),
);
