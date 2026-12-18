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

const tripInput = z.object({
  originLabel: z.string().trim().min(2).max(120),
  destinationLabel: z.string().trim().min(2).max(120),
  departAt: z.string().trim().min(10),
  seatsTotal: z.coerce.number().int().min(1).max(8),
  seatPrice: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/),
  description: z.string().trim().max(400).optional(),
  vehicle: z
    .object({
      make: z.string().trim().min(2).max(40),
      model: z.string().trim().min(1).max(40),
      year: z.coerce.number().int().min(1980).max(2100).optional(),
      plateNumber: z.string().trim().min(3).max(20),
      color: z.string().trim().max(30).optional(),
      seats: z.coerce.number().int().min(1).max(8),
    })
    .optional(),
});

/**
 * A driver's trip. Draft first, then published - the same two-step the owner
 * side uses, and the same gate: no verified driver, no live ride.
 */
providerRouter.post(
  '/trips',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const parsed = tripInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const input = parsed.data;
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const departAt = new Date(input.departAt);
    if (Number.isNaN(departAt.getTime())) throw HttpError.validation([]);
    if (departAt.getTime() < Date.now() + 15 * 60_000) {
      throw new HttpError(409, 'CONFLICT', 'Pick a departure at least fifteen minutes from now.');
    }

    const profile = await prisma.driverProfile.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });

    let vehicleId = (await prisma.vehicle.findFirst({ where: { driverProfileId: profile.id }, select: { id: true } }))?.id ?? null;
    if (!vehicleId) {
      if (!input.vehicle) {
        throw new HttpError(409, 'CONFLICT', 'Add the car that will run this trip first.');
      }
      const taken = await prisma.vehicle.findUnique({ where: { plateNumber: input.vehicle.plateNumber } });
      if (taken) throw new HttpError(409, 'CONFLICT', 'That plate number is already registered.');
      const vehicle = await prisma.vehicle.create({
        data: {
          driverProfileId: profile.id,
          make: input.vehicle.make,
          model: input.vehicle.model,
          year: input.vehicle.year ?? null,
          plateNumber: input.vehicle.plateNumber,
          color: input.vehicle.color ?? null,
          seats: input.vehicle.seats,
        },
        select: { id: true },
      });
      vehicleId = vehicle.id;
    }

    const trip = await prisma.rideTrip.create({
      data: {
        driverProfileId: profile.id,
        vehicleId,
        originLabel: input.originLabel,
        destinationLabel: input.destinationLabel,
        departAt,
        seatsTotal: input.seatsTotal,
        seatPrice: input.seatPrice,
        description: input.description ?? null,
        status: 'DRAFT',
      },
      select: { id: true, status: true, departAt: true, seatsTotal: true, seatPrice: true },
    });
    sendData(res, { trip }, 201);
  }),
);

providerRouter.post(
  '/trips/:tripId/publish',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    const profile = await prisma.driverProfile.findUnique({ where: { userId } });
    const trip = profile
      ? await prisma.rideTrip.findFirst({ where: { id: String(req.params.tripId), driverProfileId: profile.id } })
      : null;
    if (!trip) throw HttpError.notFound('That ride does not exist.');
    if (trip.departAt.getTime() <= Date.now()) {
      throw new HttpError(409, 'CONFLICT', 'That departure time has passed.');
    }
    await assertMayPublish(userId, req.auth!.role);
    const published = await prisma.rideTrip.update({
      where: { id: trip.id },
      data: { status: 'PUBLISHED', publishedAt: new Date() },
      select: { id: true, status: true, publishedAt: true },
    });
    sendData(res, { trip: published });
  }),
);
