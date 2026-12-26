import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { notifyUser } from '../../lib/notify.js';
import { requireAuth, requireRole, requireApprovedProvider } from '../../middleware/auth.js';
import { assertMayPublish } from '../verification/verification.service.js';
import { assertOwnImageUrls } from './images.routes.js';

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
  /* A rent of zero, a seat for zero, an entry for zero: a zero is a missing
     number, not a cheap one (review, 22 Dec 2026). */
  monthlyRent: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/).refine((value) => Number(value) > 0, 'The rent has to be more than zero.'),
  rooms: z.coerce.number().int().min(1).max(20),
  furnishing: z.enum(['FURNISHED', 'SEMI_FURNISHED', 'UNFURNISHED']),
});

/**
 * The number the owner shows on his own listings, and whether he shows it.
 *
 * Two things this is not: it is not the number he gave during verification
 * (that one stays private, for the reviewers), and it is not a number the
 * platform turns on for him. He sets it, and he can turn it off again, which is
 * the owner's limit for the WhatsApp button (21 Dec 2026).
 */
const contactInput = z.object({
  whatsapp: z.string().trim().regex(/^\+20(10|11|12|15)\d{8}$/).nullable(),
  visible: z.boolean(),
});

providerRouter.get(
  '/properties/contact',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const profile = await prisma.propertyOwnerProfile.findUnique({
      where: { userId: req.auth!.userId },
      select: { contactWhatsapp: true, whatsappVisible: true },
    });
    sendData(res, { contact: { whatsapp: profile?.contactWhatsapp ?? null, visible: profile?.whatsappVisible ?? false } });
  }),
);

providerRouter.put(
  '/properties/contact',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = contactInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    /* Turning it on without a number would show nothing, so say so instead. */
    if (parsed.data.visible && !parsed.data.whatsapp) {
      throw HttpError.validation([{ path: ['whatsapp'], message: 'Add the number before showing it.' }]);
    }
    const profile = await prisma.propertyOwnerProfile.upsert({
      where: { userId },
      update: { contactWhatsapp: parsed.data.whatsapp, whatsappVisible: parsed.data.visible },
      create: { userId, contactWhatsapp: parsed.data.whatsapp, whatsappVisible: parsed.data.visible },
      select: { contactWhatsapp: true, whatsappVisible: true },
    });
    await prisma.auditLog.create({
      data: {
        actorId: userId,
        action: 'OWNER_CONTACT_UPDATED',
        entityType: 'PropertyOwnerProfile',
        entityId: profile ? userId : userId,
        after: { visible: parsed.data.visible },
        ipAddress: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
      },
    });
    sendData(res, { contact: { whatsapp: profile.contactWhatsapp, visible: profile.whatsappVisible } });
  }),
);

providerRouter.post(
  '/properties',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  requireApprovedProvider,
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
    /* The pictures come with the unit. A flat added without photos could only
       be given them by editing it afterwards, and a listing with no photo is a
       listing nobody opens (owner, 25 Dec 2026). */
    const images = Array.isArray(req.body?.images) ? (req.body.images as unknown[]).filter((url): url is string => typeof url === 'string' && url.trim().length > 0).slice(0, 8) : [];
    await assertOwnImageUrls(prisma, userId, images);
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
        images: images.length
          ? { create: images.map((url, index) => ({ url: url.trim(), position: index })) }
          : undefined,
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
    // The gate: no verified owner, no listing sent for review, whatever the client asks.
    await assertMayPublish(userId, req.auth!.role);
    /* A unit with no photo used to reach the desk and pass: the review card
       said "0 صورة" and the listing went live with an empty frame on every
       card. The photo comes first, and the answer says what is missing. */
    const photos = await prisma.propertyImage.count({ where: { propertyId: property.id } });
    if (photos < 2) {
      throw new HttpError(409, 'PHOTO_REQUIRED', 'A unit needs at least two photos before the desk can review it.', { photos, needed: 2 });
    }
    /* Sending a unit for review is not publishing it. The desk decides what
       students see — the product says so on the owner's own page — so this
       moves a draft into the queue and the desk's approval is what puts it on
       the site (review, 22 Dec 2026). */
    const sent = await prisma.property.update({
      where: { id: property.id },
      data: { status: 'PENDING_REVIEW' },
    });
    sendData(res, { property: { id: sent.id, status: sent.status } });
  }),
);

/** The colours the form offers; a car's colour is stored as one of these. */
const VEHICLE_COLORS = ['WHITE','SILVER','GREY','BLACK','RED','BLUE','GREEN','BEIGE','BROWN','YELLOW','GOLD','OTHER'] as const;

const tripInput = z.object({
  originLabel: z.string().trim().min(2).max(120),
  destinationLabel: z.string().trim().min(2).max(120),
  departAt: z.string().trim().min(10),
  seatsTotal: z.coerce.number().int().min(1).max(8),
  seatPrice: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/).refine((value) => Number(value) > 0, 'A seat has to cost something.'),
  description: z.string().trim().max(400).optional(),
  vehicle: z
    .object({
      make: z.string().trim().min(2).max(40),
      model: z.string().trim().min(1).max(40),
      year: z.coerce.number().int().min(1980).max(2100).optional(),
      plateNumber: z.string().trim().min(3).max(20),
      color: z.enum(VEHICLE_COLORS).optional(),
      seats: z.coerce.number().int().min(1).max(8),
      photoUrl: z.string().trim().url().max(500).optional(),
    })
    .optional(),
});

/**
 * A driver's trip. Draft first, then published - the same two-step the owner
 * side uses, and the same gate: no verified driver, no live ride.
 */
/**
 * The driver's cars. A driver can run more than one, and can correct a plate or
 * a colour without losing the car. Anything that changes which car it is - the
 * plate, the make, the model, the seats - sends it back for review, because the
 * approval was given to a car, not to a name.
 */
const vehicleInput = z
  .object({
    make: z.string().trim().min(2).max(40),
    model: z.string().trim().min(1).max(40),
    year: z.coerce.number().int().min(1980).max(2100).nullish(),
    plateNumber: z.string().trim().min(3).max(20),
    color: z.enum(VEHICLE_COLORS).nullish(),
    seats: z.coerce.number().int().min(1).max(20),
    photoUrl: z.string().trim().url().max(500).nullish(),
  })
  .strict();

const VEHICLE_FIELDS = ['make', 'model', 'year', 'plateNumber', 'seats'] as const;

async function driverProfileId(userId: string): Promise<string> {
  const prisma = getPrisma();
  if (!prisma) throw HttpError.databaseNotConfigured();
  const profile = await prisma.driverProfile.upsert({ where: { userId }, update: {}, create: { userId } });
  return profile.id;
}

providerRouter.get(
  '/vehicles',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const profileId = await driverProfileId(req.auth!.userId);
    const vehicles = await prisma.vehicle.findMany({
      where: { driverProfileId: profileId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, make: true, model: true, year: true, plateNumber: true, color: true,
        seats: true, status: true, createdAt: true,
        _count: { select: { trips: true } },
      },
    });
    sendData(res, {
      vehicles: vehicles.map(({ _count, ...vehicle }) => ({ ...vehicle, trips: _count.trips })),
    });
  }),
);

providerRouter.post(
  '/vehicles',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const parsed = vehicleInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const input = parsed.data;
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const profileId = await driverProfileId(req.auth!.userId);
    const taken = await prisma.vehicle.findUnique({ where: { plateNumber: input.plateNumber }, select: { id: true } });
    if (taken) throw new HttpError(409, 'CONFLICT', 'That plate number is already registered.', { field: 'plateNumber' });
    const vehicle = await prisma.vehicle.create({
      data: {
        driverProfileId: profileId,
        make: input.make,
        model: input.model,
        year: input.year ?? null,
        plateNumber: input.plateNumber,
        color: input.color ?? null,
        seats: input.seats,
        photoUrl: input.photoUrl ?? null,
      },
      select: { id: true, make: true, model: true, year: true, plateNumber: true, color: true, seats: true, photoUrl: true, status: true },
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: 'VEHICLE_ADDED',
        entityType: 'Vehicle',
        entityId: vehicle.id,
        after: { plateNumber: vehicle.plateNumber, seats: vehicle.seats },
      },
    });
    sendData(res, { vehicle }, 201);
  }),
);

providerRouter.patch(
  '/vehicles/:vehicleId',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const parsed = vehicleInput.partial().safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    if (Object.keys(parsed.data).length === 0) throw HttpError.validation([]);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const profileId = await driverProfileId(req.auth!.userId);
    const current = await prisma.vehicle.findFirst({
      where: { id: String(req.params.vehicleId), driverProfileId: profileId },
      select: { id: true, plateNumber: true, seats: true, status: true },
    });
    /* Someone else's car is not "forbidden", it simply is not there. */
    if (!current) throw new HttpError(404, 'NOT_FOUND', 'That car is not on your account.');

    const input = parsed.data;
    if (input.plateNumber && input.plateNumber !== current.plateNumber) {
      const taken = await prisma.vehicle.findUnique({ where: { plateNumber: input.plateNumber }, select: { id: true } });
      if (taken) throw new HttpError(409, 'CONFLICT', 'That plate number is already registered.', { field: 'plateNumber' });
    }

    /* Seats already sold on a trip that has not left yet are a promise. */
    const seats = input.seats ?? current.seats;
    const bookedOnOneTrip = await prisma.rideTrip.findFirst({
      where: { vehicleId: current.id, departAt: { gt: new Date() }, status: 'PUBLISHED', seatsBooked: { gt: seats } },
      select: { seatsBooked: true },
    });
    if (bookedOnOneTrip) {
      throw new HttpError(409, 'CONFLICT', 'A published trip in this car already sells more seats than that.', {
        field: 'seats',
        seatsBooked: bookedOnOneTrip.seatsBooked,
      });
    }
    const identityChanged = VEHICLE_FIELDS.some(
      (field) => input[field] !== undefined && String(input[field] ?? '') !== String((current as Record<string, unknown>)[field] ?? ''),
    );
    const vehicle = await prisma.vehicle.update({
      where: { id: current.id },
      data: {
        ...(input.make !== undefined ? { make: input.make } : {}),
        ...(input.model !== undefined ? { model: input.model } : {}),
        ...(input.year !== undefined ? { year: input.year ?? null } : {}),
        ...(input.plateNumber !== undefined ? { plateNumber: input.plateNumber } : {}),
        ...(input.color !== undefined ? { color: input.color ?? null } : {}),
        ...(input.seats !== undefined ? { seats: input.seats } : {}),
        ...(input.photoUrl !== undefined ? { photoUrl: input.photoUrl ?? null } : {}),
        ...(identityChanged ? { status: 'PENDING_REVIEW' as const } : {}),
      },
      select: { id: true, make: true, model: true, year: true, plateNumber: true, color: true, seats: true, photoUrl: true, status: true },
    });
    if (identityChanged) {
      await prisma.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'VEHICLE_UPDATED',
          entityType: 'Vehicle',
          entityId: vehicle.id,
          before: { plateNumber: current.plateNumber, seats: current.seats, status: current.status },
          after: { plateNumber: vehicle.plateNumber, seats: vehicle.seats, status: vehicle.status },
        },
      });
    }
    sendData(res, { vehicle });
  }),
);

/**
 * Every ride this driver ever published.
 *
 * The dashboard shows the rides ahead. A ride that has left, or one the driver
 * cancelled, was only visible as a counter: there was no screen that listed
 * them (owner, 25 Dec 2026).
 */
providerRouter.get(
  '/trips',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const profile = await prisma.driverProfile.findUnique({
      where: { userId: req.auth!.userId },
      select: { id: true },
    });
    if (!profile) {
      sendData(res, { trips: [] });
      return;
    }
    const trips = await prisma.rideTrip.findMany({
      where: { driverProfileId: profile.id },
      orderBy: { departAt: 'desc' },
      take: 200,
      include: {
        vehicle: { select: { make: true, model: true, plateNumber: true } },
        _count: { select: { bookings: true } },
      },
    });
    sendData(res, {
      trips: trips.map((trip) => ({
        id: trip.id,
        origin: trip.originLabel,
        destination: trip.destinationLabel,
        departAt: trip.departAt.toISOString(),
        seatsTotal: trip.seatsTotal,
        seatsBooked: trip.seatsBooked,
        seatPrice: String(trip.seatPrice),
        status: trip.status,
        cancelledReason: trip.cancelledReason ?? null,
        vehicle: trip.vehicle
          ? { make: trip.vehicle.make, model: trip.vehicle.model, plateNumber: trip.vehicle.plateNumber }
          : null,
        bookings: trip._count.bookings,
      })),
    });
  }),
);

providerRouter.post(
  '/trips',
  requireAuth,
  requireRole('DRIVER'),
  requireApprovedProvider,
  asyncHandler(async (req, res) => {
    const parsed = tripInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const input = parsed.data;
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = req.auth!.userId;
    /* A driver who cannot publish must not leave a draft behind either: the
       screen writes the trip and then publishes it, so without this check a
       missing photo produced an empty ride row on every press (22 Dec 2026). */
    await assertMayPublish(userId, req.auth!.role);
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

    /* The car the driver picked, not whichever row comes first: a driver with
       two cars was publishing every ride on the older one (review, 22 Dec 2026). */
    const askedVehicleId = typeof req.body?.vehicleId === 'string' ? req.body.vehicleId : null;
    if (askedVehicleId) {
      const chosen = await prisma.vehicle.findFirst({
        where: { id: askedVehicleId, driverProfileId: profile.id },
        select: { id: true },
      });
      if (!chosen) throw HttpError.notFound('That car is not yours.');
      (req as unknown as { chosenVehicleId?: string }).chosenVehicleId = chosen.id;
    }
    const pickedId = (req as unknown as { chosenVehicleId?: string }).chosenVehicleId ?? null;
    let vehicleId = pickedId ?? (await prisma.vehicle.findFirst({ where: { driverProfileId: profile.id }, select: { id: true } }))?.id ?? null;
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
          photoUrl: input.vehicle.photoUrl ?? null,
        },
        select: { id: true },
      });
      vehicleId = vehicle.id;
    }

    /* A ride with no picture of the car is a plate number and a promise. The
       owner wants the car shown on every ride, so the gate is here, on the
       server, and the answer says what is missing (22 Dec 2026). */
    const photo = await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicleId }, select: { photoUrl: true } });
    if (!photo.photoUrl) {
      throw new HttpError(409, 'PHOTO_REQUIRED', 'Add a photo of the car before publishing a ride.', {
        field: 'vehiclePhoto',
      });
    }

    /* A trip cannot sell more seats than the car has. The check is here and
       again at publish, because the car can be edited in between. */
    const car = await prisma.vehicle.findUniqueOrThrow({ where: { id: vehicleId }, select: { seats: true } });
    if (input.seatsTotal > car.seats) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That car does not have that many seats.', {
        field: 'seatsTotal',
        seats: car.seats,
      });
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

/**
 * Cancelling a published ride, with a reason.
 *
 * A car breaks down and the seats were already sold. The driver had no way to
 * say so, and the students had no way to learn it: the ride simply stayed on
 * the site (owner, 25 Dec 2026). Every booking on the ride hears about it, with
 * the reason the driver wrote.
 */
providerRouter.post(
  '/trips/:tripId/cancel',
  requireAuth,
  requireRole('DRIVER'),
  asyncHandler(async (req, res) => {
    const input = z.object({ reason: z.string().trim().min(5).max(300) }).safeParse(req.body);
    if (!input.success) throw HttpError.validation(input.error.issues);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const profile = await prisma.driverProfile.findUnique({ where: { userId: req.auth!.userId }, select: { id: true } });
    const trip = profile
      ? await prisma.rideTrip.findFirst({
          where: { id: String(req.params.tripId), driverProfileId: profile.id },
          select: { id: true, originLabel: true, destinationLabel: true, departAt: true, status: true },
        })
      : null;
    if (!trip) throw HttpError.notFound('That ride does not exist.');
    if (!['PUBLISHED', 'FULL', 'DRAFT'].includes(trip.status)) {
      throw new HttpError(409, 'CONFLICT', 'That ride cannot be cancelled now.', { status: trip.status });
    }
    const bookings = await prisma.rideBooking.findMany({
      where: { tripId: trip.id, status: { in: ['REQUESTED', 'ACCEPTED'] } },
      select: { id: true, studentId: true },
    });
    await prisma.$transaction(async (tx) => {
      await tx.rideTrip.update({
        where: { id: trip.id },
        data: { status: 'CANCELLED', cancelledReason: input.data.reason },
      });
      for (const booking of bookings) {
        await tx.rideBooking.update({
          where: { id: booking.id },
          data: { status: 'CANCELLED_BY_DRIVER' },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'RIDE_CANCELLED_BY_DRIVER',
          entityType: 'RideTrip',
          entityId: trip.id,
          before: { status: trip.status },
          after: { status: 'CANCELLED', reason: input.data.reason, bookings: bookings.length },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
    });
    const when = trip.departAt.toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' });
    for (const booking of bookings) {
      await notifyUser(
        prisma as never,
        booking.studentId,
        'RIDE',
        ['رحلتك اتلغت', `السواق لغى رحلة ${trip.originLabel} — ${trip.destinationLabel} (${when}). السبب: ${input.data.reason}. مش هيتخصم منك حاجة، ولو دفعت كاش للسواق كلّمه يرجّعها.`],
        ['Your ride was cancelled', `The driver cancelled ${trip.originLabel} — ${trip.destinationLabel} (${when}). Reason: ${input.data.reason}. Nothing is charged to you; if you paid the driver in cash, ask him for it back.`],
        { tripId: trip.id },
      );
    }
    sendData(res, { trip: { id: trip.id, status: 'CANCELLED' }, notified: bookings.length });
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

    /* The car behind the trip has to be this driver's and verified *now*.
       The car can be edited between draft and publish, so this is checked
       again here and not only when the trip was written (review, 20 Dec 2026). */
    const car = trip.vehicleId
      ? await prisma.vehicle.findFirst({
          where: { id: trip.vehicleId, driverProfileId: trip.driverProfileId },
          select: { id: true, seats: true, status: true },
        })
      : null;
    if (!car) {
      throw new HttpError(409, 'CONFLICT', 'This trip has no car of yours behind it.', {
        field: 'vehicleId',
      });
    }
    if (car.status === 'SUSPENDED') {
      throw new HttpError(409, 'VERIFICATION_REQUIRED', 'That car is suspended and cannot sell seats.', {
        field: 'vehicleId',
        vehicleStatus: car.status,
      });
    }
    if (car.status !== 'VERIFIED') {
      throw new HttpError(409, 'VERIFICATION_REQUIRED', 'That car is not verified yet.', {
        field: 'vehicleId',
        vehicleStatus: car.status,
      });
    }
    if (trip.seatsTotal > car.seats) {
      throw new HttpError(409, 'CONFLICT', 'That car does not have that many seats any more.');
    }
    /* A price nobody else on the route charges is a price a student pays without
       knowing. Three times the median is not a judgement call: the driver is
       told the number, and has to say yes on purpose (owner, 25 Dec 2026). */
    const confirmHighPrice = Boolean((req.body as { confirmHighPrice?: boolean } | undefined)?.confirmHighPrice);
    if (!confirmHighPrice) {
      const others = await prisma.rideTrip.findMany({
        where: {
          status: 'PUBLISHED',
          departAt: { gt: new Date() },
          originLabel: trip.originLabel,
          destinationLabel: trip.destinationLabel,
          id: { not: trip.id },
        },
        select: { seatPrice: true },
        take: 20,
      });
      if (others.length >= 3) {
        const prices = others.map((row) => Number(row.seatPrice)).sort((a, b) => a - b);
        const middle = prices[Math.floor(prices.length / 2)] ?? 0;
        if (middle > 0 && Number(trip.seatPrice) > middle * 3) {
          throw new HttpError(409, 'CONFLICT', 'That price is far above the same route on SAHL.', {
            code: 'HIGH_PRICE',
            field: 'seatPrice',
            price: Number(trip.seatPrice),
            median: middle,
            confirmField: 'confirmHighPrice',
          });
        }
      }
    }
    const published = await prisma.rideTrip.update({
      where: { id: trip.id },
      data: { status: 'PUBLISHED', publishedAt: new Date() },
      select: { id: true, status: true, publishedAt: true },
    });
    sendData(res, { trip: published });
  }),
);

const propertyEditInput = z.object({
  title: z.string().trim().min(6).max(120).optional(),
  description: z.string().trim().min(20).max(4000).optional(),
  addressLine: z.string().trim().min(4).max(200).optional(),
  area: z.string().trim().min(2).max(80).optional(),
  monthlyRent: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/).optional(),
  rooms: z.coerce.number().int().min(1).max(20).optional(),
  bathrooms: z.coerce.number().int().min(1).max(10).optional(),
  furnishing: z.enum(['FURNISHED', 'SEMI_FURNISHED', 'UNFURNISHED']).optional(),
  amenities: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  nearUniversity: z.boolean().optional(),
});

const imagesInput = z.object({
  images: z
    .array(
      z.object({
        url: z.string().trim().url().max(500),
        alt: z.string().trim().max(120).optional(),
      }),
    )
    .max(8),
});

/** The listing has to belong to the caller; a stranger's id reads as missing. */
async function ownedProperty(req: { auth?: { userId: string } }, propertyId: string) {
  const prisma = getPrisma();
  if (!prisma) throw HttpError.databaseNotConfigured();
  const profile = await prisma.propertyOwnerProfile.findUnique({ where: { userId: req.auth!.userId } });
  const property = profile
    ? await prisma.property.findFirst({ where: { id: propertyId, ownerProfileId: profile.id } })
    : null;
  if (!property) throw HttpError.notFound('That listing does not exist.');
  return { prisma, property };
}

providerRouter.patch(
  '/properties/:propertyId',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = propertyEditInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const { prisma, property } = await ownedProperty(req, String(req.params.propertyId));
    /* A listing that is already live keeps its status; editing the words on it
       is not a reason to pull it off the catalogue. */
    const updated = await prisma.property.update({ where: { id: property.id }, data: parsed.data });
    sendData(res, {
      property: { id: updated.id, title: updated.title, monthlyRent: updated.monthlyRent.toFixed(2), status: updated.status },
    });
  }),
);

/**
 * Take a unit off the site for good.
 *
 * The row stays: a request a student already sent, or a stay they paid for, has
 * to keep pointing at something. What goes is the listing — the unit leaves the
 * catalogue and cannot be published again. A unit with a live request is refused,
 * because deleting it would leave a student waiting on a flat nobody will answer
 * for; the owner is told to close those requests first.
 */
providerRouter.delete(
  '/properties/:propertyId',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const { prisma, property } = await ownedProperty(req, String(req.params.propertyId));
    const open = await prisma.housingRequest.count({
      where: { propertyId: property.id, status: { in: ['SUBMITTED', 'VIEWED', 'ACCEPTED'] } },
    });
    if (open > 0) {
      throw new HttpError(
        409,
        'CONFLICT',
        'This unit still has open requests. Answer or close them before you remove it.',
      );
    }
    if (property.status === 'SUSPENDED' && property.suspendedBy === 'ADMIN') {
      throw new HttpError(409, 'CONFLICT', 'The desk already took this unit down. Contact support.');
    }
    await prisma.property.update({
      where: { id: property.id },
      data: { status: 'SUSPENDED', suspendedBy: 'OWNER' },
    });
    sendData(res, { property: { id: property.id, status: 'SUSPENDED' } });
  }),
);

providerRouter.put(
  '/properties/:propertyId/images',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = imagesInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const { prisma, property } = await ownedProperty(req, String(req.params.propertyId));
    const images = parsed.data.images;
    await assertOwnImageUrls(prisma, req.auth!.userId, images.map((image) => image.url));
    const saved = await prisma.$transaction(async (tx) => {
      await tx.propertyImage.deleteMany({ where: { propertyId: property.id } });
      for (const [position, image] of images.entries()) {
        await tx.propertyImage.create({
          data: { propertyId: property.id, url: image.url, alt: image.alt ?? null, position },
        });
      }
      return tx.propertyImage.findMany({ where: { propertyId: property.id }, orderBy: { position: 'asc' } });
    });
    sendData(res, { images: saved.map(({ id, url, alt, position }) => ({ id, url, alt, position })) });
  }),
);

/**
 * Hide a unit from students, or put it back. Hiding keeps the listing and its
 * requests; it only leaves the catalogue, and the catalogue asks for AVAILABLE.
 */
providerRouter.post(
  '/properties/:propertyId/visibility',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ visible: z.boolean() }).strict().safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    /* Going live is publishing: the same standing the rest of the provider
       side asks for. Going dark is not, and it never waits for a review —
       an owner who is suspended or unverified must still be able to take
       their own listing off the site (review, 20 Dec 2026). */
    if (parsed.data.visible) await assertMayPublish(req.auth!.userId, req.auth!.role);
    const { prisma, property } = await ownedProperty(req, String(req.params.propertyId));
    if (parsed.data.visible && !property.publishedAt) {
      throw HttpError.validation([
        { path: ['visible'], message: 'A listing goes live through review first.' },
      ]);
    }
    /* A unit the desk took down stays down until the desk puts it back: the
       owner hiding his own listing and the desk suspending it used to write the
       same status, so one press of "show" undid a decision he cannot see. */
    if (parsed.data.visible && property.status === 'SUSPENDED' && property.suspendedBy === 'ADMIN') {
      throw new HttpError(
        422,
        'VALIDATION_ERROR',
        'The desk took this unit down. Contact support before it goes back on the site.',
        { field: 'visible' },
      );
    }
    const status = parsed.data.visible ? 'AVAILABLE' : 'UNAVAILABLE';
    const updated = await prisma.property.update({
      where: { id: property.id },
      data: { status, suspendedBy: parsed.data.visible ? null : 'OWNER' },
    });
    sendData(res, { property: { id: updated.id, status: updated.status } });
  }),
);

/**
 * A study place belongs to the provider who runs it. They create it, they edit
 * its price, its pictures and its features, and the list they see is only their
 * own: the filter is on the server, not in the screen. Publishing is the admin's
 * decision, so a provider can save a place but cannot put it on the site.
 */
const studySpotInput = z
  .object({
    name: z.string().trim().min(2).max(120),
    nameEn: z.string().trim().max(120).nullish(),
    category: z.enum(['LIBRARY', 'QUIET_CAFE', 'COWORKING', 'STUDY_SPACE']),
    description: z.string().trim().max(2000).nullish(),
    addressLine: z.string().trim().min(4).max(200),
    area: z.string().trim().min(2).max(80),
    priceFrom: z
      .string()
      .regex(/^\d{1,6}(\.\d{1,2})?$/)
      .refine((value) => Number(value) > 0, 'The entry price has to be more than zero.')
      .nullish(),
    priceNote: z.string().trim().max(120).nullish(),
    amenities: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
    images: z.array(z.string().trim().min(1).max(300)).max(8).optional(),
  })
  .strict();

const slugFor = (name: string) =>
  `${name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)}-${Math.random().toString(36).slice(2, 8)}`;

providerRouter.get(
  '/study-spots',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const spots = await prisma.studySpot.findMany({
      where: { ownerId: req.auth!.userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, name: true, nameEn: true, category: true, area: true, addressLine: true,
        priceFrom: true, priceNote: true, amenities: true, status: true,
        images: { orderBy: { position: 'asc' }, select: { url: true } },
      },
    });
    sendData(res, {
      spots: spots.map((spot) => ({
        ...spot,
        priceFrom: spot.priceFrom ? spot.priceFrom.toFixed(2) : null,
        images: spot.images.map((image) => image.url),
      })),
    });
  }),
);

providerRouter.post(
  '/study-spots',
  /* Drafting stays open to any owner: a draft is invisible, and the gate that
     matters is on publishing. Gating the draft too only added friction. */
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = studySpotInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const input = parsed.data;
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    await assertOwnImageUrls(prisma, req.auth!.userId, input.images ?? []);
    const spot = await prisma.studySpot.create({
      data: {
        slug: slugFor(input.nameEn ?? input.name),
        ownerId: req.auth!.userId,
        name: input.name,
        nameEn: input.nameEn ?? null,
        category: input.category,
        description: input.description ?? null,
        addressLine: input.addressLine,
        area: input.area,
        priceFrom: input.priceFrom ?? null,
        priceNote: input.priceNote ?? null,
        amenities: input.amenities ?? [],
        status: 'DRAFT',
        images: { create: (input.images ?? []).map((url, position) => ({ url, position })) },
      },
      select: { id: true, name: true, status: true },
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: 'STUDY_SPOT_CREATED',
        entityType: 'StudySpot',
        entityId: spot.id,
        after: { name: spot.name, status: spot.status },
      },
    });
    sendData(res, { spot }, 201);
  }),
);

/* A study place was saved as a draft and nothing could ever publish it: the
   desk had no route for it either, so the feature ended at a draft nobody
   could see. Publishing is the owner's, behind the same gate as a unit. */
providerRouter.post(
  '/study-spots/:spotId/publish',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  requireApprovedProvider,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const current = await prisma.studySpot.findFirst({
      where: { id: String(req.params.spotId), ownerId: req.auth!.userId },
      select: { id: true, name: true, status: true, images: { select: { id: true } } },
    });
    if (!current) throw new HttpError(404, 'NOT_FOUND', 'That place is not on your account.');
    if (current.images.length === 0) {
      throw new HttpError(409, 'PHOTO_REQUIRED', 'Add a photo of the place before you publish it.');
    }
    const spot = await prisma.studySpot.update({
      where: { id: current.id },
      data: { status: 'PUBLISHED' },
      select: { id: true, status: true },
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: 'STUDY_SPOT_PUBLISHED',
        entityType: 'StudySpot',
        entityId: spot.id,
        before: { status: current.status },
        after: { status: spot.status },
      },
    });
    sendData(res, { spot });
  }),
);

providerRouter.patch(
  '/study-spots/:spotId',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = studySpotInput.partial().safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    if (Object.keys(parsed.data).length === 0) throw HttpError.validation([]);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const input = parsed.data;
    const current = await prisma.studySpot.findFirst({
      where: { id: String(req.params.spotId), ownerId: req.auth!.userId },
      select: { id: true, name: true, priceFrom: true },
    });
    if (!current) throw new HttpError(404, 'NOT_FOUND', 'That place is not on your account.');
    await assertOwnImageUrls(prisma, req.auth!.userId, input.images ?? []);

    const spot = await prisma.$transaction(async (tx) => {
      if (input.images) {
        await tx.studySpotImage.deleteMany({ where: { studySpotId: current.id } });
        await tx.studySpotImage.createMany({
          data: input.images.map((url, position) => ({ studySpotId: current.id, url, position })),
        });
      }
      return tx.studySpot.update({
        where: { id: current.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.nameEn !== undefined ? { nameEn: input.nameEn ?? null } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.description !== undefined ? { description: input.description ?? null } : {}),
          ...(input.addressLine !== undefined ? { addressLine: input.addressLine } : {}),
          ...(input.area !== undefined ? { area: input.area } : {}),
          ...(input.priceFrom !== undefined ? { priceFrom: input.priceFrom ?? null } : {}),
          ...(input.priceNote !== undefined ? { priceNote: input.priceNote ?? null } : {}),
          ...(input.amenities !== undefined ? { amenities: input.amenities } : {}),
        },
        select: {
          id: true, name: true, nameEn: true, category: true, area: true, addressLine: true,
          priceFrom: true, priceNote: true, amenities: true, status: true,
          images: { orderBy: { position: 'asc' }, select: { url: true } },
        },
      });
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: 'STUDY_SPOT_UPDATED',
        entityType: 'StudySpot',
        entityId: spot.id,
        before: { name: current.name, priceFrom: current.priceFrom?.toFixed(2) ?? null },
        after: { name: spot.name, priceFrom: spot.priceFrom?.toFixed(2) ?? null },
      },
    });
    sendData(res, {
      spot: { ...spot, priceFrom: spot.priceFrom ? spot.priceFrom.toFixed(2) : null, images: spot.images.map((image) => image.url) },
    });
  }),
);

/* ------------------------------------------------------- viewing slots */
/* The owner opens times they are willing to show the place; a student books
   one. A viewing is then an appointment two people agreed on, not a wish the
   student typed into a free field (owner, 23 Dec 2026). */

const slotInput = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
});

providerRouter.get(
  '/properties/:propertyId/viewings',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const { prisma, property } = await ownedProperty(req, String(req.params.propertyId));
    const slots = await prisma.viewingSlot.findMany({
      where: { propertyId: property.id },
      orderBy: { startsAt: 'asc' },
      include: {
        requests: {
          select: { id: true, reference: true, status: true, student: { select: { fullName: true } } },
        },
      },
    });
    sendData(res, {
      slots: slots.map((slot) => ({
        id: slot.id,
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
        status: slot.status,
        requests: slot.requests,
      })),
    });
  }),
);

providerRouter.post(
  '/properties/:propertyId/viewings',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const parsed = slotInput.safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);
    const { prisma, property } = await ownedProperty(req, String(req.params.propertyId));
    const startsAt = new Date(parsed.data.startsAt);
    const endsAt = new Date(parsed.data.endsAt);
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw HttpError.validation([{ path: ['endsAt'], message: 'The slot has to end after it starts.' }]);
    }
    if (startsAt.getTime() < Date.now()) {
      throw HttpError.validation([{ path: ['startsAt'], message: 'Pick a time that has not passed.' }]);
    }
    const slot = await prisma.viewingSlot.create({ data: { propertyId: property.id, startsAt, endsAt } });
    sendData(res, { slot: { id: slot.id, startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString(), status: slot.status } }, 201);
  }),
);

providerRouter.delete(
  '/viewings/:slotId',
  requireAuth,
  requireRole('PROPERTY_OWNER'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const profile = await prisma.propertyOwnerProfile.findUnique({ where: { userId: req.auth!.userId } });
    const slot = profile
      ? await prisma.viewingSlot.findFirst({ where: { id: String(req.params.slotId), property: { ownerProfileId: profile.id } } })
      : null;
    if (!slot) throw HttpError.notFound('That slot does not exist.');
    if (slot.status !== 'OPEN') {
      throw new HttpError(409, 'CONFLICT', 'Someone has booked this time; answer their request instead of deleting it.');
    }
    await prisma.viewingSlot.delete({ where: { id: slot.id } });
    sendData(res, { id: slot.id, deleted: true });
  }),
);
