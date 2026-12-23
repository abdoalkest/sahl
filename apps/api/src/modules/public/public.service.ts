import type { PrismaClient } from '@prisma/client';
import type {
  OfferCard,
  PropertyCard,
  PublicHome,
  StudySpotCard,
  TripCard,
} from '@sahl/shared';

/**
 * The home page reads only what is genuinely published: approved offers inside
 * their validity window, published study spots, published trips with a free
 * seat, and available properties. Nothing here invents a listing; when a table
 * is empty the answer is an empty array and the page shows its empty state.
 */
const CARD_LIMIT = 6;

function money(value: { toFixed(digits: number): string } | null | undefined): string | null {
  return value ? value.toFixed(2) : null;
}

function discountLabel(
  type: 'PERCENTAGE' | 'FIXED_AMOUNT' | 'NONE',
  value: { toFixed(digits: number): string } | null,
): string | null {
  if (type === 'NONE' || !value) return null;
  if (type === 'PERCENTAGE') return `${value.toFixed(0)}%`;
  return `${value.toFixed(2)} EGP`;
}

/**
 * There is no "was" price unless a shop wrote one.
 *
 * This used to divide the price by the discount to work the old price out, so a
 * 35 pound offer with ten percent off claimed it had been 39 — a number no shop
 * ever set, shown to a student as a saving (review, 22 Dec 2026). Until the
 * offer carries its own original price, the card shows the price and the
 * discount, and no invented history.
 */
export function priceBefore(..._args: unknown[]): string | null {
  return null;
}

import { countCatalog, loadCatalog } from './catalog.js';

export async function loadPublicHome(prisma: PrismaClient): Promise<PublicHome> {
  const now = new Date();

  /* One rule per collection, used twice: once to take the cards the page shows
     and once to count everything that is live. The hero used to count the cards
     themselves, so a catalogue of ten properties said six (owner, 22 Dec 2026). */
  const offersWhere = { status: 'APPROVED' as const, approvedAt: { not: null }, approvedBy: { role: 'ADMIN' as const }, startsAt: { lte: now }, endsAt: { gt: now }, OR: [{ kind: 'STUDENT_DISCOUNT' as const }, { quantityAvailable: { gt: 0 } }], restaurant: { isActive: true, verificationStatus: 'VERIFIED' as const, owner: { status: 'ACTIVE' as const, deletedAt: null } } };
  const studySpotsWhere = { status: 'PUBLISHED' as const };
  const tripsWhere = {
    status: 'PUBLISHED' as const,
    publishedAt: { lte: now },
    seatsBooked: { lt: prisma.rideTrip.fields.seatsTotal },
    vehicle: { status: 'VERIFIED' as const },
    driverProfile: { user: { status: 'ACTIVE' as const, role: 'DRIVER' as const, deletedAt: null, verificationRequests: { some: { status: 'VERIFIED' as const, role: 'DRIVER' as const }, none: { status: 'SUSPENDED' as const, role: 'DRIVER' as const } } } },
    departAt: { gt: now },
  };
  const propertiesWhere = { status: 'AVAILABLE' as const, publishedAt: { lte: now }, ownerProfile: { user: { status: 'ACTIVE' as const, role: 'PROPERTY_OWNER' as const, deletedAt: null, verificationRequests: { some: { status: 'VERIFIED' as const, role: 'PROPERTY_OWNER' as const }, none: { status: 'SUSPENDED' as const, role: 'PROPERTY_OWNER' as const } } } } };

  const [offers, studySpots, trips, properties] = await Promise.all([
    prisma.offer.findMany({
      where: offersWhere,
      orderBy: [{ createdAt: 'desc' }],
      take: CARD_LIMIT,
      include: { restaurant: { select: { name: true, nameEn: true } } },
    }),
    prisma.studySpot.findMany({
      where: studySpotsWhere,
      orderBy: [{ createdAt: 'desc' }],
      take: CARD_LIMIT,
      include: { images: { orderBy: { position: 'asc' }, take: 1 } },
    }),
    prisma.rideTrip.findMany({
      where: tripsWhere,
      orderBy: [{ departAt: 'asc' }],
      take: CARD_LIMIT,
      include: {
        vehicle: { select: { make: true, model: true, photoUrl: true } },
        driverProfile: { include: { user: { select: { fullName: true, fullNameEn: true } } } },
      },
    }),
    prisma.property.findMany({
      where: propertiesWhere,
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      take: CARD_LIMIT,
      include: { images: { orderBy: { position: 'asc' }, take: 1 } },
    }),
    /* The number on the front page is the number of cards the catalogue shows,
       so it is read from the catalogue itself rather than counted in a second
       place that can disagree with it (owner, 22 Dec 2026). */
    Promise.resolve(0),
    Promise.resolve(0),
    Promise.resolve(0),
    Promise.resolve(0),
  ]);

  /* One page, one number: the counts ask the same questions the service page
     asks, and answer with a number instead of four full catalogues. */
  const [offerCount, studySpotCount, tripCount, propertyCount] = await Promise.all([
    countCatalog(prisma, 'offers'),
    countCatalog(prisma, 'study-spots'),
    countCatalog(prisma, 'transport'),
    countCatalog(prisma, 'housing'),
  ]);

  const offerCards: OfferCard[] = offers.map((offer) => ({
    id: offer.id,
    title: offer.title,
    titleEn: offer.titleEn ?? null,
    providerName: offer.restaurant?.name ?? '',
    providerNameEn: offer.restaurant?.nameEn ?? null,
    businessType: offer.businessType,
    discountLabel: discountLabel(offer.discountType, offer.discountValue),
    price: money(offer.price),
    priceBefore: priceBefore(offer.price, offer.discountType, offer.discountValue),
    imageUrl: offer.imageUrl,
    endsAt: offer.endsAt.toISOString(),
  }));

  const studySpotCards: StudySpotCard[] = studySpots.map((spot) => ({
    id: spot.id,
    name: spot.name,
    nameEn: spot.nameEn,
    category: spot.category,
    area: spot.area,
    priceFrom: money(spot.priceFrom),
    imageUrl: spot.images[0]?.url ?? null,
  }));

  const tripCards: TripCard[] = trips
    .filter((trip) => trip.seatsBooked < trip.seatsTotal)
    .map((trip) => ({
      id: trip.id,
      originLabel: trip.originLabel,
      destinationLabel: trip.destinationLabel,
      departAt: trip.departAt.toISOString(),
      seatsAvailable: trip.seatsTotal - trip.seatsBooked,
      seatPrice: trip.seatPrice.toFixed(2),
      driverName: trip.driverProfile.user.fullName,
      driverNameEn: trip.driverProfile.user.fullNameEn ?? null,
      vehicleLabel: [trip.vehicle.make, trip.vehicle.model].filter(Boolean).join(' '),
      vehiclePhoto: trip.vehicle.photoUrl ?? null,
    }));

  const propertyCards: PropertyCard[] = properties.map((property) => ({
    id: property.id,
    title: property.title,
    titleEn: property.titleEn,
    area: property.area,
    monthlyRent: property.monthlyRent.toFixed(2),
    rooms: property.rooms,
    propertyType: property.propertyType,
    furnishing: property.furnishing,
    imageUrl: property.images[0]?.url ?? null,
  }));

  return {
    live: true,
    generatedAt: new Date().toISOString(),
    counts: {
      offers: offerCount,
      studySpots: studySpotCount,
      trips: tripCount,
      properties: propertyCount,
    },
    collections: {
      offers: offerCards,
      studySpots: studySpotCards,
      trips: tripCards,
      properties: propertyCards,
    },
  };
}
