import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { assertMayPublish } from '../verification/verification.service.js';

/**
 * The provider side of a listing. Creating one is open to any owner; publishing
 * it is not, and the check is here in the API rather than in a screen.
 */
export const providerRouter = Router();

const propertyInput = z.object({
  title: z.string().trim().min(6).max(120),
  description: z.string().trim().min(20).max(4000),
  propertyType: z.enum(['FULL_APARTMENT', 'ROOM', 'SHARED_HOUSING']),
  addressLine: z.string().trim().min(4).max(200),
  area: z.string().trim().min(2).max(80),
  monthlyRent: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/),
  rooms: z.coerce.number().int().min(1).max(20),
  furnishing: z.enum(['FURNISHED', 'SEMI_FURNISHED', 'UNFURNISHED']),
});

providerRouter.post(
  '/properties',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = propertyInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const profile = await prisma.propertyOwnerProfile.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });
    const property = await prisma.property.create({
      data: {
        ownerProfileId: profile.id,
        title: parsed.data.title,
        description: parsed.data.description,
        propertyType: parsed.data.propertyType,
        addressLine: parsed.data.addressLine,
        area: parsed.data.area,
        monthlyRent: parsed.data.monthlyRent,
        rooms: parsed.data.rooms,
        furnishing: parsed.data.furnishing,
        status: 'DRAFT',
      },
    });
    sendData(res, { property: { id: property.id, status: property.status } }, 201);
  }),
);

providerRouter.post(
  '/properties/:propertyId/publish',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const profile = await prisma.propertyOwnerProfile.findUnique({ where: { userId } });
    const property = profile
      ? await prisma.property.findFirst({ where: { id: String(req.params.propertyId), ownerProfileId: profile.id } })
      : null;
    if (!property) throw HttpError.notFound('That listing does not exist.');
    // The gate: no verified owner, no published listing, whatever the client asks.
    await assertMayPublish(userId, req.auth!.role);
    const published = await prisma.property.update({
      where: { id: property.id },
      data: { status: 'AVAILABLE', publishedAt: new Date() },
    });
    sendData(res, { property: { id: published.id, status: published.status, publishedAt: published.publishedAt } });
  }),
);
