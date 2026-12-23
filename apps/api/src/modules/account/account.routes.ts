import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth } from '../../middleware/auth.js';
import express from 'express';
import { ALLOWED_IMAGE_TYPES, assertImage, assertOwnImageUrls, imageUrlFor, looksLikeImage } from '../provider/images.routes.js';
import { ImageRejected, reencodeImage } from '../../lib/images.js';

/**
 * What a person is owed on their own account (audit 12.3): a copy of everything
 * the platform holds about them, and a way to close the account. Closing hides
 * them from the public side at once, keeps the financial record a shop or a
 * driver needs, and never claims a deletion it did not do.
 */
export const accountRouter = Router();
accountRouter.use(requireAuth);

const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null);
const amount = (value: { toString(): string } | null | undefined) => (value === null || value === undefined ? null : value.toString());

/* The account's own photo. Providers are asked for it before they publish, and
   the student pages show it next to a name. */
accountRouter.put(
  '/avatar',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const parsed = z.object({ url: z.string().url().max(500).nullable() }).safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    /* A photo has to be one this account uploaded. Taking any address meant a
       stranger's picture, an off-site tracker or a broken host could be written
       onto the account and shown next to the person's name. Clearing it is
       still allowed. */
    if (parsed.data.url) {
      await assertOwnImageUrls(prisma, req.auth!.userId, [parsed.data.url]);
      if (!/\/api\/v1\/public\/images\/[a-z0-9]+\/?$/i.test(parsed.data.url.trim())) {
        throw new HttpError(422, 'VALIDATION_ERROR', 'Upload the photo here; an address from another site is not accepted.', {
          field: 'avatar',
        });
      }
    }
    const user = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { avatarUrl: parsed.data.url },
      select: { id: true, avatarUrl: true },
    });
    sendData(res, { user });
  }),
);

/* The account's own photo, sent as the file itself.
   Providers are asked for a photo before they publish anything, and until now
   the only way to set one was a URL nobody could produce: the account page had
   no control for it, so a verified driver could never publish a ride. */
accountRouter.post(
  '/avatar',
  express.raw({ type: [...ALLOWED_IMAGE_TYPES], limit: '3mb' }),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const declared = req.get('content-type')?.split(';')[0]?.trim();
    assertImage(declared, bytes.length);
    if (!looksLikeImage(bytes, declared)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'The file is not the type it claims to be.', {
        field: 'image',
        declared,
      });
    }
    /* Rewritten before it is stored: a profile photo carries a camera's
       location as often as not, and this one is shown next to a person's name. */
    let stored = bytes;
    let storedType = declared;
    try {
      const clean = await reencodeImage(bytes);
      stored = clean.bytes;
      storedType = clean.mimeType;
    } catch (error) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That picture could not be read.', {
        field: 'image',
        reason: error instanceof ImageRejected ? error.reason : 'unreadable',
      });
    }
    const asset = await prisma.imageAsset.create({
      data: {
        ownerId: req.auth!.userId,
        kind: 'AVATAR',
        mimeType: storedType,
        sizeBytes: stored.length,
        data: new Uint8Array(stored),
      },
      select: { id: true },
    });
    const user = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { avatarUrl: imageUrlFor(req, asset.id) },
      select: { id: true, avatarUrl: true },
    });
    sendData(res, { user });
  }),
);

accountRouter.get(
  '/data-export',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { studentProfile: true, driverProfile: true, propertyOwnerProfile: true },
    });
    if (!user) throw HttpError.notFound('That account does not exist.');

    const [rideBookings, orders, housingRequests, reviews, favorites, cafeCodes, complaints, notifications, sessions, properties, restaurants, trips] =
      await Promise.all([
        prisma.rideBooking.findMany({ where: { studentId: userId }, include: { trip: true }, orderBy: { createdAt: 'desc' } }),
        prisma.order.findMany({ where: { studentId: userId }, include: { restaurant: { select: { name: true } }, items: true }, orderBy: { createdAt: 'desc' } }),
        prisma.housingRequest.findMany({ where: { studentId: userId }, include: { property: { select: { title: true } } }, orderBy: { createdAt: 'desc' } }),
        prisma.review.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' } }),
        prisma.favorite.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
        prisma.cafeCode.findMany({ where: { studentId: userId }, orderBy: { createdAt: 'desc' } }),
        prisma.complaint.findMany({ where: { reporterId: userId }, orderBy: { createdAt: 'desc' } }),
        prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
        prisma.userSession.findMany({ where: { userId }, select: { createdAt: true, expiresAt: true, revokedAt: true, ipAddress: true } }),
        prisma.property.findMany({ where: { ownerProfile: { userId } }, select: { id: true, title: true, status: true, monthlyRent: true, createdAt: true } }),
        prisma.restaurant.findMany({ where: { ownerId: userId }, select: { id: true, name: true, isActive: true, verificationStatus: true, createdAt: true } }),
        prisma.rideTrip.findMany({ where: { driverProfile: { userId } }, select: { id: true, originLabel: true, destinationLabel: true, departAt: true, status: true } }),
      ]);

    /* The audit trail of the account's own actions, and the documents on file
       by name, type and size: an export that leaves them out is not the whole
       of what the platform holds (review, 20 Dec 2026 — HIGH-PRIVACY-01). */
    const [auditTrail, verificationDocuments] = await Promise.all([
      prisma.auditLog.findMany({ where: { actorId: userId }, orderBy: { createdAt: 'desc' } }),
      prisma.verificationDocument.findMany({
        where: { verificationRequest: { userId } },
        select: {
          id: true,
          type: true,
          mimeType: true,
          sizeBytes: true,
          status: true,
          uploadedAt: true,
          reviewedAt: true,
          reviewNote: true,
          verificationRequest: { select: { id: true, role: true, status: true } },
        },
        orderBy: { uploadedAt: 'desc' },
      }),
    ]);

    res.setHeader('content-disposition', `attachment; filename="sahl-data-${userId}.json"`);
    res.setHeader('cache-control', 'no-store');
    sendData(res, {
      exportedAt: new Date().toISOString(),
      note: 'This is everything SAHL holds about this account, including the audit trail and the documents on file by name, type and size. The document files themselves are not included.',
      account: {
        id: user.id,
        fullName: user.fullName,
        fullNameEn: user.fullNameEn,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
        createdAt: iso(user.createdAt),
        emailVerifiedAt: iso(user.emailVerifiedAt),
        phoneVerifiedAt: iso(user.phoneVerifiedAt),
        studentProfile: user.studentProfile,
        driverProfile: user.driverProfile ? { city: user.driverProfile.city, createdAt: iso(user.driverProfile.createdAt) } : null,
        propertyOwnerProfile: user.propertyOwnerProfile ? { city: user.propertyOwnerProfile.city, createdAt: iso(user.propertyOwnerProfile.createdAt) } : null,
      },
      rides: rideBookings.map((row) => ({
        reference: row.reference, status: row.status, seats: row.seats, total: amount(row.totalAmount),
        createdAt: iso(row.createdAt),
        trip: row.trip ? { from: row.trip.originLabel, to: row.trip.destinationLabel, departsAt: iso(row.trip.departAt), status: row.trip.status } : null,
      })),
      orders: orders.map((row) => ({
        reference: row.reference, status: row.status, total: amount(row.total), createdAt: iso(row.createdAt),
        place: row.restaurant?.name ?? null,
        items: row.items.map((item) => ({ title: item.titleSnapshot, quantity: item.quantity, unitPrice: amount(item.unitPrice) })),
      })),
      housingRequests: housingRequests.map((row) => ({
        reference: row.reference, status: row.status, createdAt: iso(row.createdAt), unit: row.property?.title ?? null,
      })),
      reviews: reviews.map((row) => ({ id: row.id, rating: row.rating, comment: row.comment, status: row.status, createdAt: iso(row.createdAt) })),
      favorites: favorites.map((row) => ({ targetType: row.targetType, targetId: row.targetId, createdAt: iso(row.createdAt) })),
      cafeCodes: cafeCodes.map((row) => ({ code: row.code, status: row.status, createdAt: iso(row.createdAt) })),
      complaints: complaints.map((row) => ({ reference: row.reference, category: row.category, status: row.status, description: row.description, createdAt: iso(row.createdAt) })),
      notifications: notifications.map((row) => ({ title: row.titleAr, body: row.bodyAr, readAt: iso(row.readAt), createdAt: iso(row.createdAt) })),
      sessions: sessions.map((row) => ({ createdAt: iso(row.createdAt), expiresAt: iso(row.expiresAt), revokedAt: iso(row.revokedAt), ipAddress: row.ipAddress })),
      listings: {
        properties: properties.map((row) => ({ id: row.id, title: row.title, status: row.status, monthlyRent: amount(row.monthlyRent), createdAt: iso(row.createdAt) })),
        restaurants: restaurants.map((row) => ({ id: row.id, name: row.name, isActive: row.isActive, verificationStatus: row.verificationStatus, createdAt: iso(row.createdAt) })),
        trips: trips.map((row) => ({ id: row.id, from: row.originLabel, to: row.destinationLabel, departsAt: iso(row.departAt), status: row.status })),
      },
      documents: verificationDocuments.map((row) => ({
        id: row.id,
        name: `${row.type}-${row.id}.${row.mimeType.split('/')[1] ?? 'bin'}`,
        type: row.type,
        mimeType: row.mimeType,
        sizeBytes: row.sizeBytes,
        status: row.status,
        request: row.verificationRequest,
        uploadedAt: iso(row.uploadedAt),
        reviewedAt: iso(row.reviewedAt),
        reviewNote: row.reviewNote,
      })),
      auditTrail: auditTrail.map((row) => ({
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        before: row.before,
        after: row.after,
        ipAddress: row.ipAddress,
        createdAt: iso(row.createdAt),
      })),
    });
  }),
);

const deleteInput = z.object({ confirm: z.literal('DELETE') }).strict();

accountRouter.post(
  '/delete',
  asyncHandler(async (req, res) => {
    const parsed = deleteInput.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'Type DELETE to confirm closing the account.', { field: 'confirm' });
    }
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, status: true, deletedAt: true, role: true } });
    if (!user) throw HttpError.notFound('That account does not exist.');
    if (user.deletedAt) {
      sendData(res, { account: { status: 'DEACTIVATED', closedAt: iso(user.deletedAt), alreadyClosed: true } });
      return;
    }

    const closedAt = new Date();
    /* A closed account is erased, not just hidden (review, 20 Dec 2026 —
       CRITICAL-PRIVACY-02). Everything that names the person goes: the name,
       the email, the phone, the password, the student details, the pictures,
       the verification documents, the sessions, the notifications, the
       favourites and the codes. The financial record stays — orders, bookings,
       cafe codes — pointing at a row that no longer says who it
       was, which is the anonymous reference a tax record needs. */
    const anonymous = {
      fullName: 'حساب مغلق',
      fullNameEn: 'Closed account',
      email: `closed-${userId}@deleted.invalid`,
      phone: `+2000${userId.replace(/\D/g, '').padStart(9, '0').slice(-9)}`,
      passwordHash: `closed:${randomBytes(24).toString('hex')}`,
      lastLoginAt: null,
      emailVerifiedAt: null,
      phoneVerifiedAt: null,
    };
    const kept = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { ...anonymous, status: 'DEACTIVATED', deletedAt: closedAt },
      });
      /* The student record and the pictures are personal data, not a record. */
      await tx.studentProfile.updateMany({
        where: { userId },
        data: { avatarUrl: null, studentNumber: `closed-${userId}`, city: null },
      });
      await tx.driverProfile.updateMany({ where: { userId }, data: { nationalIdCiphertext: null, city: null } });
      await tx.imageAsset.deleteMany({ where: { ownerId: userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.favorite.deleteMany({ where: { userId } });
      await tx.verificationCode.deleteMany({ where: { userId } });
      const documents = await tx.verificationDocument.deleteMany({
        where: { verificationRequest: { userId } },
      });
      /* Every session is removed, not only revoked: the row carries an address
         and a device, and there is nobody left to sign in with. */
      await tx.userSession.deleteMany({ where: { userId } });
      /* The public side stops showing the person: their reviews, their listings
         and their rides leave the catalogue, while the rows stay for the record. */
      const reviews = await tx.review.updateMany({ where: { authorId: userId, status: 'PUBLISHED' }, data: { status: 'HIDDEN' } });
      const restaurants = await tx.restaurant.updateMany({ where: { ownerId: userId }, data: { isActive: false } });
      const properties = await tx.property.updateMany({
        where: { ownerProfile: { userId }, status: 'AVAILABLE' },
        data: { status: 'UNAVAILABLE' },
      });
      const trips = await tx.rideTrip.updateMany({
        where: { driverProfile: { userId }, status: 'PUBLISHED' },
        data: { status: 'CANCELLED' },
      });
      /* What a shop, a driver or the tax record needs is kept: the bookings and
         orders this account made stay, with the account they belong to. */
      const orders = await tx.order.count({ where: { studentId: userId } });
      const rideBookings = await tx.rideBooking.count({ where: { studentId: userId } });
      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: 'ACCOUNT_CLOSED',
          entityType: 'USER',
          entityId: userId,
          after: { role: user.role, reviewsHidden: reviews.count, restaurantsClosed: restaurants.count, propertiesHidden: properties.count, tripsCancelled: trips.count },
        },
      });
      return { reviewsHidden: reviews.count, restaurantsClosed: restaurants.count, propertiesHidden: properties.count, tripsCancelled: trips.count, orders, rideBookings, documents: documents.count };
    });

    sendData(res, {
      account: {
        status: 'DEACTIVATED',
        closedAt: closedAt.toISOString(),
        signedOut: true,
        erased: { documents: kept.documents, sessions: true, notifications: true, favorites: true, images: true },
        hidden: { reviews: kept.reviewsHidden, listings: kept.restaurantsClosed + kept.propertiesHidden, rides: kept.tripsCancelled },
        kept: { orders: kept.orders, rideBookings: kept.rideBookings },
        note: 'The account is erased: name, email, phone, password, student details, pictures, documents, sessions and notifications are gone. Orders and bookings stay as a financial record, attached to an anonymous reference.',
      },
    });
  }),
);
