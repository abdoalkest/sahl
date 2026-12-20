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
 * The price before the discount, from the one model that holds it: the offer
 * stores what the student pays and how much comes off, and this turns the two
 * into the "was / now" pair the cards show. Nothing is invented: a percentage
 * of 100 or a discount that does not lower the price gives nothing back.
 */
export function priceBefore(
  price: { toFixed(digits: number): string } | null,
  type: 'PERCENTAGE' | 'FIXED_AMOUNT' | 'NONE',
  value: { toFixed(digits: number): string } | null,
): string | null {
  if (!price || !value || type === 'NONE') return null;
  const now = Number(price.toFixed(2));
  const off = Number(value.toFixed(2));
  if (!Number.isFinite(now) || !Number.isFinite(off) || now <= 0 || off <= 0) return null;
  if (type === 'PERCENTAGE' && off >= 100) return null;
  const before = type === 'PERCENTAGE' ? now / (1 - off / 100) : now + off;
  if (!Number.isFinite(before) || before <= now) return null;
  /* A "was" price is a price someone set, not the answer to a division: it is
     shown in whole pounds, and it snaps to a round five when that is closer. */
  const nearestFive = Math.round(before / 5) * 5;
  const rounded = Math.abs(before - nearestFive) <= 1 ? nearestFive : Math.round(before);
  if (rounded <= now) return null;
  return rounded.toFixed(2);
}

export async function loadPublicHome(prisma: PrismaClient): Promise<PublicHome> {
  const now = new Date();

  const [offers, studySpots, trips, properties] = await Promise.all([
    prisma.offer.findMany({
      where: { status: 'APPROVED', approvedAt: { not: null }, approvedBy: { role: 'ADMIN' }, startsAt: { lte: now }, endsAt: { gt: now }, OR: [{kind: 'STUDENT_DISCOUNT'}, {quantityAvailable:{gt:0}}], restaurant: { isActive: true, verificationStatus: 'VERIFIED', owner: { status: 'ACTIVE', deletedAt: null } } },
      orderBy: [{ createdAt: 'desc' }],
      take: CARD_LIMIT,
      include: { restaurant: { select: { name: true } } },
    }),
    prisma.studySpot.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: [{ createdAt: 'desc' }],
      take: CARD_LIMIT,
      include: { images: { orderBy: { position: 'asc' }, take: 1 } },
    }),
    prisma.rideTrip.findMany({
      where: {
        status: 'PUBLISHED',
        publishedAt: { lte: now },
        seatsBooked: { lt: prisma.rideTrip.fields.seatsTotal },
        vehicle: { status: 'VERIFIED' },
        driverProfile: { user: { status: 'ACTIVE', role: 'DRIVER', deletedAt: null, verificationRequests: { some: { status: 'VERIFIED', role: 'DRIVER' }, none: { status: 'SUSPENDED', role: 'DRIVER' } } } },
        departAt: { gt: now },
      },
      orderBy: [{ departAt: 'asc' }],
      take: CARD_LIMIT,
      include: {
        vehicle: { select: { make: true, model: true } },
        driverProfile: { include: { user: { select: { fullName: true, fullNameEn: true } } } },
      },
    }),
    prisma.property.findMany({
      where: { status: 'AVAILABLE', publishedAt: { lte: now }, ownerProfile: { user: { status: 'ACTIVE', role: 'PROPERTY_OWNER', deletedAt: null, verificationRequests: { some: { status: 'VERIFIED', role: 'PROPERTY_OWNER' }, none: { status: 'SUSPENDED', role: 'PROPERTY_OWNER' } } } } },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      take: CARD_LIMIT,
      include: { images: { orderBy: { position: 'asc' }, take: 1 } },
    }),
  ]);

  const offerCards: OfferCard[] = offers.map((offer) => ({
    id: offer.id,
    title: offer.title,
    providerName: offer.restaurant?.name ?? '',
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
    collections: {
      offers: offerCards,
      studySpots: studySpotCards,
      trips: tripCards,
      properties: propertyCards,
    },
  };
}
