import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { requireMfa } from '../../middleware/mfa.js';
import { resetForColleague } from '../auth/mfa.service.js';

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
  requireMfa,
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
        /* Suspending moves the account's session generation as well as deleting
           the sessions it holds: a cookie copied elsewhere stops working too
           (owner, 23 Dec 2026). */
        data: { status: 'SUSPENDED', suspendedReason: parsed.data.reason, sessionVersion: { increment: 1 } },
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
  requireMfa,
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
  requireMfa,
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

/* A new unit waits for the desk before students see it. Without this list the
   wait was one-sided: the owner was told "still waiting for review" and nobody
   had a screen to review it on. */
adminUsersRouter.get(
  '/properties',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const status = typeof req.query.status === 'string' ? req.query.status : 'PENDING_REVIEW';
    const rows = await prisma.property.findMany({
      where: { status: status as never },
      orderBy: [{ createdAt: 'asc' }],
      take: 100,
      include: {
        ownerProfile: { include: { user: { select: { id: true, fullName: true, email: true, phone: true } } } },
        images: { select: { id: true } },
      },
    });
    sendData(res, {
      properties: rows.map((row) => ({
        id: row.id,
        title: row.title,
        area: row.area,
        addressLine: row.addressLine,
        monthlyRent: row.monthlyRent.toString(),
        rooms: row.rooms,
        bathrooms: row.bathrooms,
        furnishing: row.furnishing,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
        photos: row.images.length,
        owner: row.ownerProfile.user,
      })),
    });
  }),
);

adminUsersRouter.post(
  '/properties/:id/status',
  requireMfa,
  asyncHandler(async (req, res) => {
    const parsed = z
      /* REJECTED is the answer to a unit that was sent for review: the desk
         looked and said no, and the owner reads why. Without it the only way to
         refuse a listing was to publish it and then take it down (owner,
         22 Dec 2026). */
      .object({ status: z.enum(['SUSPENDED', 'AVAILABLE', 'UNAVAILABLE', 'REJECTED']), reason: z.string().trim().min(5).max(300) })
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
        data: {
          status: parsed.data.status,
          suspendedBy: parsed.data.status === 'SUSPENDED' ? 'ADMIN' : null,
          /* Approving a unit is what puts it on the site: the owner only ever
             sends it for review. */
          ...(parsed.data.status === 'AVAILABLE' ? { publishedAt: new Date() } : {}),
          /* A rejected or suspended unit leaves the site: publishedAt is what
             the catalogue reads, so it goes back to null. */
          ...(parsed.data.status === 'REJECTED' || parsed.data.status === 'SUSPENDED' ? { publishedAt: null } : {}),
        },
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

/* The desk needs to see what is live before it can take anything down. */
adminUsersRouter.get(
  '/trips',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const status = typeof req.query.status === 'string' ? req.query.status : 'PUBLISHED';
    const rows = await prisma.rideTrip.findMany({
      where: { status: status as never },
      orderBy: [{ departAt: 'asc' }],
      take: 100,
      include: {
        driverProfile: { include: { user: { select: { id: true, fullName: true, phone: true } } } },
        vehicle: { select: { make: true, model: true, plateNumber: true } },
      },
    });
    sendData(res, {
      trips: rows.map((row) => ({
        id: row.id,
        origin: row.originLabel,
        destination: row.destinationLabel,
        departAt: row.departAt.toISOString(),
        seatsTotal: row.seatsTotal,
        seatsBooked: row.seatsBooked,
        seatPrice: row.seatPrice.toString(),
        status: row.status,
        driver: row.driverProfile.user,
        vehicle: row.vehicle ? `${row.vehicle.make} ${row.vehicle.model}` : null,
      })),
    });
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

/* A desk account that lost its phone: a colleague with a working code clears
   the factor, the reason goes in the log with their name, and the owner is
   told it happened. */

adminUsersRouter.post(
  '/users/:id/mfa-reset',
  requireMfa,
  asyncHandler(async (req, res) => {
    const parsed = z.object({ reason: z.string().trim().min(5).max(300) }).strict().safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const actor = await prisma.user.findUnique({ where: { id: req.auth!.userId }, select: { id: true, fullName: true } });
    if (!actor) throw HttpError.notFound('That account does not exist.');
    sendData(res, await resetForColleague(prisma, actor, String(req.params.id), parsed.data.reason));
  }),
);
