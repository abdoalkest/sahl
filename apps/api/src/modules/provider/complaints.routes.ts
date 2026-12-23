import { Router } from 'express';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * What was said about a provider's own listing.
 *
 * A complaint names what it is about (an offer, a trip, a place). The provider
 * who owns that thing can read the ones that name it, and nothing else: not the
 * complaints about another shop, and not the reporter's contact details. The
 * desk still decides; this is the provider's view of the same record
 * (owner decision, 22 Dec 2026).
 */
export const providerComplaintsRouter = Router();
providerComplaintsRouter.use(requireAuth, requireRole('DRIVER', 'PROPERTY_OWNER', 'RESTAURANT_OWNER'));

providerComplaintsRouter.get(
  '/complaints',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const me = req.auth!;

    /* The listings this account owns, per role. */
    const targets: Array<{ targetType: 'OFFER' | 'TRIP' | 'PROPERTY' | 'RESTAURANT'; targetId: string }> = [];
    if (me.role === 'RESTAURANT_OWNER') {
      const restaurants = await prisma.restaurant.findMany({ where: { ownerId: me.userId }, select: { id: true } });
      for (const row of restaurants) targets.push({ targetType: 'RESTAURANT', targetId: row.id });
      const offers = await prisma.offer.findMany({ where: { restaurant: { ownerId: me.userId } }, select: { id: true } });
      for (const row of offers) targets.push({ targetType: 'OFFER', targetId: row.id });
    } else if (me.role === 'DRIVER') {
      const profile = await prisma.driverProfile.findFirst({ where: { userId: me.userId }, select: { id: true } });
      if (profile) {
        const trips = await prisma.rideTrip.findMany({ where: { driverProfileId: profile.id }, select: { id: true } });
        for (const row of trips) targets.push({ targetType: 'TRIP', targetId: row.id });
      }
    } else {
      const profile = await prisma.propertyOwnerProfile.findFirst({ where: { userId: me.userId }, select: { id: true } });
      if (profile) {
        const places = await prisma.property.findMany({ where: { ownerProfileId: profile.id }, select: { id: true } });
        for (const row of places) targets.push({ targetType: 'PROPERTY', targetId: row.id });
      }
    }

    if (targets.length === 0) return sendData(res, { items: [], counts: { open: 0, resolved: 0 } });

    const rows = await prisma.complaint.findMany({
      where: { OR: targets.map(({ targetType, targetId }) => ({ targetType, targetId })) },
      orderBy: [{ createdAt: 'desc' }],
      take: 40,
      select: {
        id: true,
        reference: true,
        category: true,
        description: true,
        status: true,
        resolution: true,
        resolvedAt: true,
        createdAt: true,
        targetType: true,
        targetId: true,
      },
    });

    const open = rows.filter((row) => row.status === 'OPEN' || row.status === 'IN_REVIEW').length;
    sendData(res, {
      items: rows.map((row) => ({
        id: row.id,
        reference: row.reference,
        category: row.category,
        /* The words are the student's own; the provider reads them as written. */
        description: row.description,
        status: row.status,
        resolution: row.resolution,
        resolvedAt: row.resolvedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        about: row.targetType,
      })),
      counts: { open, resolved: rows.length - open },
    });
  }),
);
