import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * The desk's hand on people and on what is published.
 *
 * Everything here is a decision that changes someone else's account or takes a
 * listing off the platform, so each one writes an audit row with the actor, the
 * reason and the time, and tells the person it happened to. Two things it will
 * not do: an admin cannot suspend himself, and cannot leave the platform with no
 * admin at all.
 */
export const adminUsersRouter = Router();

adminUsersRouter.use(requireAuth, requireRole('ADMIN'));

const ROLES = ['STUDENT', 'DRIVER', 'PROPERTY_OWNER', 'RESTAURANT_OWNER', 'ADMIN'] as const;

const shape = (row: {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  status: string;
  createdAt: Date;
  avatarUrl: string | null;
  suspendedReason?: string | null;
}) => ({
  id: row.id,
  name: row.fullName,
  email: row.email,
  phone: row.phone,
  role: row.role,
  status: row.status,
  avatarUrl: row.avatarUrl,
  suspendedReason: row.suspendedReason ?? null,
  createdAt: row.createdAt.toISOString(),
});

adminUsersRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const q = String(req.query.q ?? '').trim();
    const role = String(req.query.role ?? '').toUpperCase();
    const status = String(req.query.status ?? '').toUpperCase();
    const rows = await prisma.user.findMany({
      where: {
        deletedAt: null,
        ...(ROLES.includes(role as never) ? { role: role as never } : {}),
        ...(['ACTIVE', 'SUSPENDED', 'DEACTIVATED'].includes(status) ? { status: status as never } : {}),
        ...(q.length > 0
          ? {
              OR: [
                { fullName: { contains: q, mode: 'insensitive' as const } },
                { email: { contains: q, mode: 'insensitive' as const } },
                { phone: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        avatarUrl: true,
        createdAt: true,
        suspendedReason: true,
      },
    });
    sendData(res, { users: rows.map(shape) });
  }),
);

/** How many admins are still standing, so the last one cannot be removed. */
async function adminsLeft(prisma: NonNullable<ReturnType<typeof getPrisma>>, excludingId: string): Promise<number> {
  return prisma.user.count({
    where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null, id: { not: excludingId } },
  });
}

adminUsersRouter.post(
  '/users/:id/suspend',
  asyncHandler(async (req, res) => {
    const parsed = z.object({ reason: z.string().trim().min(5).max(300) }).strict().safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const targetId = String(req.params.id);
    if (targetId === req.auth!.userId) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'You cannot suspend your own account.', { field: 'id' });
    }
    const target = await prisma.user.findUnique({
      where: { id: targetId },
      select: { id: true, role: true, status: true, fullName: true },
    });
    if (!target || target.id === req.auth!.userId) throw HttpError.notFound('That account does not exist.');
    if (target.status === 'SUSPENDED') throw new HttpError(409, 'CONFLICT', 'That account is already suspended.');
    if (target.role === 'ADMIN' && (await adminsLeft(prisma, target.id)) === 0) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That is the last admin. Promote someone else first.');
    }
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: target.id },
        data: { status: 'SUSPENDED', suspendedReason: parsed.data.reason },
        select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, avatarUrl: true, createdAt: true, suspendedReason: true },
      });
      await tx.userSession.deleteMany({ where: { userId: target.id } });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'USER_SUSPENDED',
          entityType: 'User',
          entityId: target.id,
          before: { status: target.status },
          after: { status: 'SUSPENDED', reason: parsed.data.reason },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      await tx.notification.create({
        data: {
          userId: target.id,
          type: 'SYSTEM',
          titleAr: 'حسابك اتوقف',
          titleEn: 'Your account was suspended',
          bodyAr: parsed.data.reason,
          bodyEn: parsed.data.reason,
        },
      });
      return row;
    });
    sendData(res, { user: shape(updated) });
  }),
);

adminUsersRouter.post(
  '/users/:id/reactivate',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const target = await prisma.user.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, status: true, deletedAt: true },
    });
    if (!target || target.deletedAt !== null) throw HttpError.notFound('That account does not exist.');
    if (target.status === 'ACTIVE') throw new HttpError(409, 'CONFLICT', 'That account is already active.');
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: target.id },
        data: { status: 'ACTIVE', suspendedReason: null },
        select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, avatarUrl: true, createdAt: true, suspendedReason: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'USER_REACTIVATED',
          entityType: 'User',
          entityId: target.id,
          before: { status: target.status },
          after: { status: 'ACTIVE' },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      await tx.notification.create({
        data: {
          userId: target.id,
          type: 'SYSTEM',
          titleAr: 'حسابك رجع شغال',
          titleEn: 'Your account is active again',
          bodyAr: 'تقدر تدخل وتستخدم سهل زي الأول.',
          bodyEn: 'You can sign in and use SAHL again.',
        },
      });
      return row;
    });
    sendData(res, { user: shape(updated) });
  }),
);

adminUsersRouter.post(
  '/users/:id/role',
  asyncHandler(async (req, res) => {
    const parsed = z.object({ role: z.enum(ROLES) }).strict().safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const target = await prisma.user.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, role: true, status: true },
    });
    if (!target) throw HttpError.notFound('That account does not exist.');
    if (target.role === parsed.data.role) throw new HttpError(409, 'CONFLICT', 'That account already has this role.');
    if (target.role === 'ADMIN' && (await adminsLeft(prisma, target.id)) === 0) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That is the last admin. Promote someone else first.');
    }
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: target.id },
        data: { role: parsed.data.role },
        select: { id: true, fullName: true, email: true, phone: true, role: true, status: true, avatarUrl: true, createdAt: true, suspendedReason: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'USER_ROLE_CHANGED',
          entityType: 'User',
          entityId: target.id,
          before: { role: target.role },
          after: { role: parsed.data.role },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      return row;
    });
    sendData(res, { user: shape(updated) });
  }),
);

/* ------------------------------------------------- what is published, too */

adminUsersRouter.post(
  '/properties/:id/status',
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ status: z.enum(['SUSPENDED', 'AVAILABLE', 'UNAVAILABLE']), reason: z.string().trim().min(5).max(300) })
      .strict()
      .safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const property = await prisma.property.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, status: true, title: true, ownerProfile: { select: { userId: true } } },
    });
    if (!property) throw HttpError.notFound('That unit does not exist.');
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.property.update({
        where: { id: property.id },
        data: { status: parsed.data.status, suspendedBy: parsed.data.status === 'SUSPENDED' ? 'ADMIN' : null },
        select: { id: true, title: true, status: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'PROPERTY_STATUS_CHANGED',
          entityType: 'Property',
          entityId: property.id,
          before: { status: property.status },
          after: { status: parsed.data.status, reason: parsed.data.reason },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      await tx.notification.create({
        data: {
          userId: property.ownerProfile.userId,
          type: 'SYSTEM',
          titleAr: parsed.data.status === 'SUSPENDED' ? 'الوحدة اتشالت' : 'حالة الوحدة اتغيرت',
          titleEn: parsed.data.status === 'SUSPENDED' ? 'Your unit was taken down' : 'Your unit changed state',
          bodyAr: `${property.title}: ${parsed.data.reason}`,
          bodyEn: `${property.title}: ${parsed.data.reason}`,
        },
      });
      return row;
    });
    sendData(res, { property: updated });
  }),
);

adminUsersRouter.post(
  '/trips/:id/cancel',
  asyncHandler(async (req, res) => {
    const parsed = z.object({ reason: z.string().trim().min(5).max(300) }).strict().safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const trip = await prisma.rideTrip.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, status: true, originLabel: true, destinationLabel: true, driverProfile: { select: { userId: true } } },
    });
    if (!trip) throw HttpError.notFound('That ride does not exist.');
    if (trip.status === 'CANCELLED') throw new HttpError(409, 'CONFLICT', 'That ride is already cancelled.');
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.rideTrip.update({
        where: { id: trip.id },
        data: { status: 'CANCELLED', cancelledReason: parsed.data.reason },
        select: { id: true, status: true, cancelledReason: true },
      });
      const riders = await tx.rideBooking.findMany({
        where: { tripId: trip.id, status: { in: ['REQUESTED', 'ACCEPTED'] } },
        select: { id: true, studentId: true },
      });
      await tx.rideBooking.updateMany({
        where: { id: { in: riders.map((rider) => rider.id) } },
        data: { status: 'CANCELLED_BY_DRIVER', cancelReason: parsed.data.reason },
      });
      /* A ride that will not happen must not leave a payment waiting: the ledger
         would count money for a trip nobody takes. Money already taken goes back
         as REFUNDED, money never taken is CANCELLED. */
      await tx.payment.updateMany({
        where: { rideBookingId: { in: riders.map((rider) => rider.id) }, status: { in: ['PENDING', 'AUTHORIZED'] } },
        data: { status: 'CANCELLED' },
      });
      await tx.payment.updateMany({
        where: { rideBookingId: { in: riders.map((rider) => rider.id) }, status: { in: ['PAID', 'PARTIALLY_REFUNDED'] } },
        data: { status: 'REFUNDED' },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'TRIP_CANCELLED_BY_ADMIN',
          entityType: 'RideTrip',
          entityId: trip.id,
          before: { status: trip.status },
          after: { status: 'CANCELLED', reason: parsed.data.reason, riders: riders.length },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      const line = `${trip.originLabel} → ${trip.destinationLabel}`;
      for (const rider of riders) {
        await tx.notification.create({
          data: {
            userId: rider.studentId,
            type: 'RIDE',
            titleAr: 'الرحلة اتلغت',
            titleEn: 'Your ride was cancelled',
            bodyAr: `${line}: ${parsed.data.reason}`,
            bodyEn: `${line}: ${parsed.data.reason}`,
          },
        });
      }
      await tx.notification.create({
        data: {
          userId: trip.driverProfile.userId,
          type: 'RIDE',
          titleAr: 'الإدارة لغت الرحلة',
          titleEn: 'The desk cancelled your ride',
          bodyAr: `${line}: ${parsed.data.reason}`,
          bodyEn: `${line}: ${parsed.data.reason}`,
        },
      });
      return row;
    });
    sendData(res, { trip: updated });
  }),
);
