import { Router } from 'express';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { issueCodeForAdmin } from '../auth/auth.service.js';

/**
 * No SMS provider is connected, so a mobile number cannot confirm itself. The
 * admin closes that gap by hand: one click, recorded in the audit log with who
 * did it and when, so the account is never verified silently.
 */
export const adminPhoneRouter = Router();

adminPhoneRouter.use(requireAuth, requireRole('ADMIN'));

adminPhoneRouter.get(
  '/phones',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const users = await prisma.user.findMany({
      where: { phoneVerifiedAt: null, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      take: 30,
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        emailVerifiedAt: true,
        createdAt: true,
      },
    });
    sendData(res, {
      users: users.map((user) => ({
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        emailVerified: Boolean(user.emailVerifiedAt),
        createdAt: user.createdAt,
      })),
    });
  }),
);

adminPhoneRouter.post(
  '/phones/:userId/verify',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = String(req.params.userId);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true, phone: true, phoneVerifiedAt: true },
    });
    if (!user) throw HttpError.notFound('That account does not exist.');
    if (user.phoneVerifiedAt) {
      sendData(res, { user: { id: user.id, phone: user.phone, phoneVerified: true }, already: true });
      return;
    }
    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: user.id },
        data: { phoneVerifiedAt: now },
        select: { id: true, phone: true, phoneVerifiedAt: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'PHONE_VERIFIED_BY_ADMIN',
          entityType: 'User',
          entityId: user.id,
          before: { phoneVerifiedAt: null },
          after: { phoneVerifiedAt: now.toISOString() },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return row;
    });
    sendData(res, {
      user: { id: updated.id, phone: updated.phone, phoneVerified: Boolean(updated.phoneVerifiedAt) },
      verifiedAt: updated.phoneVerifiedAt,
      by: req.auth!.userId,
    });
  }),
);

/**
 * With no mail or SMS provider, a code cannot reach the student on its own. The
 * admin can issue one here and pass it on: the code is generated fresh, shown
 * once in this answer, and the issue is written to the audit log. Nothing is
 * stored in the clear and the student is still the one who confirms it.
 */
adminPhoneRouter.post(
  '/codes/:userId',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = String(req.params.userId);
    const purpose = req.body?.purpose === 'PHONE_VERIFICATION' ? 'PHONE_VERIFICATION' : 'EMAIL_VERIFICATION';
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true, email: true, phone: true, emailVerifiedAt: true, phoneVerifiedAt: true },
    });
    if (!user) throw HttpError.notFound('That account does not exist.');
    if (purpose === 'EMAIL_VERIFICATION' && user.emailVerifiedAt) {
      throw new HttpError(409, 'CONFLICT', 'That email is already confirmed.');
    }
    if (purpose === 'PHONE_VERIFICATION' && user.phoneVerifiedAt) {
      throw new HttpError(409, 'CONFLICT', 'That mobile number is already confirmed.');
    }
    const issued = await issueCodeForAdmin(prisma, user.id, purpose);
    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: 'VERIFICATION_CODE_ISSUED_BY_ADMIN',
        entityType: 'USER',
        entityId: user.id,
        after: { purpose },
      },
    });
    sendData(res, {
      code: issued.code,
      purpose,
      target: purpose === 'PHONE_VERIFICATION' ? user.phone : user.email,
      note: 'Shown once. Pass it to the account holder; it expires in ten minutes.',
    });
  }),
);
