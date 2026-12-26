import { Prisma, type PrismaClient } from '@prisma/client';
import { whatsappDigits } from '../../lib/phone.js';
import { SERVICES, type CatalogRecord, type CatalogResults } from '@sahl/shared';
import { z } from 'zod';
import { searchVariants } from '../../lib/arabic.js';
import { publicName, publicPlate } from '../../lib/privacy.js';

export const serviceSchema = z.enum(SERVICES);
const optionalDecimal = z.string().regex(/^\d{1,8}(\.\d{1,2})?$/).optional();
/* A filter checkbox. The app sends `1`, but a shared link or an old bookmark can
   carry `true`, `on` or `yes` — and a query string that fails validation turns
   the whole results page into an error card. Any of those means "on". */
const flag = z.enum(['1','true','on','yes']).optional().transform(v => v !== undefined);
export const catalogSchema = z.object({
  q: z.string().trim().max(100).optional(), area: z.string().trim().max(80).optional(),
  start: z.string().trim().max(80).optional(), end: z.string().trim().max(80).optional(),
  kind: z.string().max(30).optional(), category: z.string().trim().max(40).optional(), furnishing: z.enum(['FURNISHED','SEMI_FURNISHED','UNFURNISHED']).optional(),
  date: z.iso.date().optional(), min: optionalDecimal, max: optionalDecimal,
  rooms: z.coerce.number().int().min(1).max(50).optional(), seats: z.coerce.number().int().min(1).max(50).optional(),
  campus: flag, wifi: flag, power: flag, quiet: flag,
  page: z.coerce.number().int().min(1).max(1000).default(1), locale: z.enum(['ar','en']).default('ar'),
  /* The order the reader asked for: the newest, the cheapest, or the closest to
     the university gate. Without it a catalogue is whatever the database
     happened to return (owner, 23 Dec 2026). */
  sort: z.enum(['new','cheap','near']).optional(),
  /* Only the places people rated at least this well. The average is taken over
     every published review, the same number the card shows (owner, 23 Dec
     2026). */
  minRating: z.coerce.number().min(1).max(5).optional(),
}).refine(v => !v.min || !v.max || new Prisma.Decimal(v.min).lte(v.max), {message:'Minimum exceeds maximum'});

type Service = z.infer<typeof serviceSchema>;
type Filters = z.infer<typeof catalogSchema>;
/* A page holds the whole catalogue of a small city: a visitor should not have to
   press "next" to see the thirtieth meal (owner, 22 Dec 2026). */
const limit = 32;
/* % and _ are pattern characters in SQL: a search for "%" used to return the
   whole catalogue. They are escaped so the box searches for what was typed
   (review, 23 Dec 2026). */
const literal = (s: string) => s.replace(/([\\%_])/g, '\\$1');
const contains = (s: string) => ({contains: literal(s), mode: 'insensitive' as const});
/* Tanta University's main gate. A distance is measured from here, so "قريب من
   الجامعة" is a number of metres rather than a tick box. */
const CAMPUS = { lat: 30.7893, lng: 31.0012 };
/**
 * The targets whose published reviews average at least `min`.
 *
 * Filtering after the page is read would give a half-empty page and a wrong
 * "more" flag, so the bar is applied in the query as a list of ids.
 */
async function ratedAtLeast(prisma: PrismaClient, targetType: 'PROPERTY' | 'OFFER' | 'STUDY_SPOT', min: number): Promise<string[]> {
  const rows = await prisma.review.groupBy({
    by: ['targetId'],
    where: { targetType, status: 'PUBLISHED' },
    _avg: { rating: true },
  });
  return rows.filter((row) => (row._avg.rating ?? 0) >= min).map((row) => row.targetId);
}

function distanceKm(lat: Prisma.Decimal | null, lng: Prisma.Decimal | null): number | null {
  if (lat === null || lng === null) return null;
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(Number(lat) - CAMPUS.lat);
  const dLng = toRad(Number(lng) - CAMPUS.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(CAMPUS.lat)) * Math.cos(toRad(Number(lat))) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(a)) * 100) / 100;
}
/* The badge a provider carries is only honest while the papers behind it are
   valid: a licence or an insurance note that has run out takes the badge away
   until it is renewed. One query answers it for the page's providers at once
   (owner, 23 Dec 2026). */
async function verifiedProviders(prisma: PrismaClient, userIds: Array<string | null | undefined>): Promise<Set<string>> {
  const ids = [...new Set(userIds.filter((value): value is string => typeof value === 'string' && value.length > 0))];
  if (ids.length === 0) return new Set();
  const requests = await prisma.verificationRequest.findMany({
    where: { userId: { in: ids }, status: 'VERIFIED' },
    select: { userId: true, documents: { select: { expiresAt: true } } },
  });
  const ok = new Set<string>();
  const now = Date.now();
  for (const request of requests) {
    const expired = request.documents.some((doc) => doc.expiresAt !== null && doc.expiresAt.getTime() < now);
    if (!expired) ok.add(request.userId);
  }
  return ok;
}

/* Arabic is written several ways for the same word: «إسكان» and «اسكان» are one
   word, and so are «مدرسه» and «مدرسة». A search that matched the raw string
   found neither when the reader typed the other, so the term is expanded into
   its spellings and every field is tried against each (owner, 23 Dec 2026). */
const optionalMoney = (p: Prisma.Decimal | null) => p?.toFixed(2);
const keys = {
  property: z.enum(['FULL_APARTMENT','ROOM','SHARED_HOUSING']),
  study: z.enum(['LIBRARY','QUIET_CAFE','COWORKING','STUDY_SPACE']),
  offer: z.enum(['FOOD','STUDENT_DISCOUNT']),
};
function coordinates(lat: Prisma.Decimal | null, lng: Prisma.Decimal | null): [string,string] | undefined {
  return lat && lng ? [lat.toString(),lng.toString()] : undefined;
}
function dayBounds(date: string) {
  // Resolve civil midnight in Cairo with the runtime's timezone data, including DST.
  const start = new Date(`${date}T00:00:00Z`);
  const dayAfter = new Date(start.valueOf() + 86_400_000);
  const formatter = new Intl.DateTimeFormat('en-US', {timeZone:'Africa/Cairo',timeZoneName:'longOffset'});
  const fromWall = (t:Date) => {
    const offset = formatter.formatToParts(new Date(t.valueOf() - 14_400_000)).find(p=>p.type==='timeZoneName')?.value ?? 'GMT+02:00';
    return new Date(`${t.toISOString().slice(0,10)}T00:00:00${offset.slice(3)}`);
  };
  return { gte: fromWall(start), lt: fromWall(dayAfter) };
}

/* The offer's own `code` column is the merchant's code, not ours: publishing it
   in the public catalogue handed anyone the string a shop uses at its counter.
   The student's code comes from /cafe-codes, which issues one per student and
   counts it (review, 21 Dec 2026). */
/**
 * How many listings the catalogue would show, without building a single card.
 *
 * The front page used to load four whole catalogues (with their pictures and
 * their joins) just to print four numbers, which cost four seconds on a page
 * that is the first thing a visitor sees (measured 22 Dec 2026). The filters are
 * the same ones loadCatalog applies, written once here for counting.
 */
export async function countCatalog(prisma: PrismaClient, service: Service): Promise<number> {
  const now = new Date();
  const ownerApproved = (role: 'DRIVER' | 'PROPERTY_OWNER') => ({
    status: 'ACTIVE' as const,
    deletedAt: null,
    role,
    verificationRequests: { some: { status: 'VERIFIED' as const, role }, none: { status: 'SUSPENDED' as const, role } },
  });
  if (service === 'offers') {
    return prisma.offer.count({
      where: {
        status: 'APPROVED',
        approvedAt: { not: null },
        approvedBy: { role: 'ADMIN' },
        startsAt: { lte: now },
        endsAt: { gt: now },
        restaurant: { isActive: true, verificationStatus: 'VERIFIED', owner: { status: 'ACTIVE', deletedAt: null } },
        OR: [{ imageUrl: { not: null } }, { restaurant: { logoUrl: { not: null } } }],
        AND: [{ OR: [{ kind: 'STUDENT_DISCOUNT' }, { quantityAvailable: { gt: 0 } }] }],
      },
    });
  }
  if (service === 'study-spots') {
    return prisma.studySpot.count({ where: { status: 'PUBLISHED' } });
  }
  if (service === 'housing') {
    return prisma.property.count({
      where: { status: 'AVAILABLE', publishedAt: { lte: now }, ownerProfile: { user: ownerApproved('PROPERTY_OWNER') }, images: { some: {} } },
    });
  }
  return prisma.rideTrip.count({
    where: {
      status: 'PUBLISHED',
      publishedAt: { lte: now },
      departAt: { gt: now },
      seatsBooked: { lt: prisma.rideTrip.fields.seatsTotal },
      vehicle: { status: 'VERIFIED' },
      driverProfile: { user: ownerApproved('DRIVER') },
    },
  });
}


/**
 * Whether a price is out of line with the market on this platform.
 *
 * The comparison is the platform's own published listings, not an opinion: the
 * median of the same route, or of flats in the same area with the same number of
 * rooms. A listing well above that median says so on its page and points at a
 * cheaper one, so a student is not left to find out afterwards (owner, 25 Dec
 * 2026).
 */
type PriceCheck = { high: boolean; median: number; cheaper: { id: string; title: string; price: number } | null };

async function priceCheck(prisma: PrismaClient, service: Service, item: CatalogRecord): Promise<PriceCheck | null> {
  const price = Number(item.price);
  if (!Number.isFinite(price) || price <= 0) return null;
  const now = new Date();
  const median = (values: number[]) => {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  };

  if (service === 'transport') {
    const destination = String(item.extras.destination ?? '');
    const others = await prisma.rideTrip.findMany({
      where: {
        status: 'PUBLISHED',
        publishedAt: { lte: now },
        departAt: { gt: now },
        seatsBooked: { lt: prisma.rideTrip.fields.seatsTotal },
        originLabel: item.title,
        destinationLabel: destination,
      },
      orderBy: { seatPrice: 'asc' },
      take: 20,
      select: { id: true, originLabel: true, destinationLabel: true, seatPrice: true },
    });
    const comparable = others.filter((row) => row.id !== item.id).map((row) => Number(row.seatPrice));
    if (comparable.length < 2) return null;
    const middle = median(comparable);
    const cheaper = others.find((row) => row.id !== item.id && Number(row.seatPrice) < price);
    return {
      high: price > middle * 1.2,
      median: Number(middle.toFixed(2)),
      cheaper: cheaper
        ? { id: cheaper.id, title: `${cheaper.originLabel} → ${cheaper.destinationLabel}`, price: Number(cheaper.seatPrice) }
        : null,
    };
  }

  if (service === 'housing') {
    const rooms = Number(item.extras.rooms ?? 0);
    const others = await prisma.property.findMany({
      where: {
        status: 'AVAILABLE',
        publishedAt: { lte: now },
        area: item.area ?? undefined,
        ...(rooms > 0 ? { rooms } : {}),
      },
      orderBy: { monthlyRent: 'asc' },
      take: 20,
      select: { id: true, title: true, monthlyRent: true },
    });
    const comparable = others.filter((row) => row.id !== item.id).map((row) => Number(row.monthlyRent));
    if (comparable.length < 2) return null;
    const middle = median(comparable);
    const cheaper = others.find((row) => row.id !== item.id && Number(row.monthlyRent) < price);
    return {
      high: price > middle * 1.2,
      median: Number(middle.toFixed(2)),
      cheaper: cheaper ? { id: cheaper.id, title: cheaper.title, price: Number(cheaper.monthlyRent) } : null,
    };
  }

  return null;
}

/**
 * `viewerId` is who is asking, when somebody is. It changes one thing only: the
 * driver's name on a ride the student has already booked, because meeting the
 * driver is the point of that page. Everywhere else a stranger reads the
 * shortened name (owner decision, 25 Dec 2026).
 */
export async function loadCatalog(prisma: PrismaClient, service: Service, filters: Filters, id?: string, viewerId?: string | null): Promise<CatalogResults> {
  let items: CatalogRecord[];
  const {q,area,min,max,page,kind,category} = filters;
  const skip = id ? 0 : (page-1)*limit;
  const take = id ? 1 : limit + 1;
  const price = min || max ? { gte: min, lte: max } : undefined;
  const now = new Date();
  const img = { select: {url:true}, orderBy:{position:'asc' as const}, take: id ? 10 : 1 };
  const areaMatch = area ? contains(area) : undefined;
  const ownerApproved = (role:'DRIVER'|'PROPERTY_OWNER') => ({status:'ACTIVE' as const, deletedAt:null, role, verificationRequests:{some:{status:'VERIFIED' as const,role},none:{status:'SUSPENDED' as const,role}}});

  if (service === 'offers') {
    const parsedKind = keys.offer.safeParse(kind);
    if (kind && !parsedKind.success) return {items:[],hasMore:false,page};
    const offerRated = filters.minRating ? await ratedAtLeast(prisma, 'OFFER', filters.minRating) : null;
    const rows = await prisma.offer.findMany({skip,take,orderBy:[{endsAt:'asc'},{id:'asc'}],where:{id:id ?? (offerRated ? { in: offerRated } : undefined),status:'APPROVED',approvedAt:{not:null},approvedBy:{role:'ADMIN'},startsAt:{lte:now},endsAt:{gt:now},kind:parsedKind.data,area:areaMatch,price,category:category?{slug:category}:undefined,
      restaurant:{isActive:true,verificationStatus:'VERIFIED',owner:{status:'ACTIVE',deletedAt:null}},
      /* A dish with no photo of its own and no kitchen logo is not shown: a
         card with an empty frame reads as a broken listing, not a cheap meal. */
      OR:[{imageUrl:{not:null}},{restaurant:{logoUrl:{not:null}}}],
      AND:[{OR:[{kind:'STUDENT_DISCOUNT'},{quantityAvailable:{gt:0}}]}, ...(q ? [{ OR: searchVariants(q).flatMap((v) => [{title:contains(v)},{titleEn:contains(v)},{restaurant:{name:contains(v)}},{description:contains(v)}]) }] : [])]},include:{restaurant:{select:{name:true,nameEn:true,logoUrl:true,phone:true,whatsappNumber:true,slug:true}},category:{select:{nameAr:true,nameEn:true}}}});
    items=rows.map(r=>({id:r.id,title:r.title,titleEn:r.titleEn,description:r.description,descriptionEn:r.descriptionEn,area:r.area,price:optionalMoney(r.price),provider:r.restaurant?.name,providerEn:r.restaurant?.nameEn??null,kind:r.kind,images:r.imageUrl?[r.imageUrl]:(r.restaurant?.logoUrl?[r.restaurant.logoUrl]:[]),extras:{category:r.category?.[filters.locale==='ar'?'nameAr':'nameEn']??null,endsAt:r.endsAt.toISOString(),code:null,terms:r.terms,discountType:r.discountType,discount:r.discountValue?.toFixed(2)??null,originalPrice:r.originalPrice===null||r.originalPrice===undefined?null:optionalMoney(r.originalPrice),pickup:r.pickupEnabled,delivery:r.deliveryEnabled,deliveryFee:optionalMoney(r.deliveryFee)??null,minutes:r.preparationMinutes,quantity:r.quantityAvailable,restaurantId:r.restaurantId??null,
      /* The shop's own line, so the student can order over WhatsApp with the
         details already written, or talk to the kitchen here (owner, 25 Dec
         2026). */
      whatsapp:whatsappDigits(r.restaurant?.whatsappNumber ?? r.restaurant?.phone ?? null),
      phone:r.restaurant?.phone??null,restaurantSlug:r.restaurant?.slug??null}}));
  } else if(service === 'study-spots') {
    const category = keys.study.safeParse(kind);
    if (kind && !category.success) return {items:[],hasMore:false,page};
    const spotRated = filters.minRating ? await ratedAtLeast(prisma, 'STUDY_SPOT', filters.minRating) : null;
    const rows=await prisma.studySpot.findMany({skip,take,orderBy:[{createdAt:'desc'},{id:'asc'}],where:{id:id ?? (spotRated ? { in: spotRated } : undefined),status:'PUBLISHED',category:category.data,area:areaMatch,priceFrom:price,nearUniversity:filters.campus?true:undefined,wifi:filters.wifi?true:undefined,powerOutlets:filters.power?true:undefined,quiet:filters.quiet?true:undefined,OR:q?searchVariants(q).flatMap((v)=>[{name:contains(v)},{area:contains(v)},{description:contains(v)},{addressLine:contains(v)}]):undefined},include:{images:img,openingHours:true}});
    items=rows.map(r=>({id:r.id,title:r.name,titleEn:r.nameEn??null,description:r.description,area:r.area,kind:r.category,price:optionalMoney(r.priceFrom),images:r.images.map(x=>x.url),coordinates:coordinates(r.latitude,r.longitude),features:r.amenities,hours:r.openingHours.map(({day,opensMinute,closesMinute,isClosed})=>({day,opensMinute,closesMinute,isClosed})),extras:{address:r.addressLine,wifi:r.wifi,power:r.powerOutlets,quiet:r.quiet,near:r.nearUniversity,priceNote:r.priceNote}}));
  } else if(service === 'housing') {
    const category = keys.property.safeParse(kind);
    if (kind && !category.success) return {items:[],hasMore:false,page};
    const homeRated = filters.minRating ? await ratedAtLeast(prisma, 'PROPERTY', filters.minRating) : null;
    const rows=await prisma.property.findMany({skip,take,orderBy:filters.sort==='cheap'?[{monthlyRent:'asc'},{id:'asc'}]:[{publishedAt:'desc'},{id:'asc'}],where:{id:id ?? (homeRated ? { in: homeRated } : undefined),status:'AVAILABLE',publishedAt:{lte:now},propertyType:category.data,area:areaMatch,monthlyRent:price,nearUniversity:filters.campus?true:undefined,rooms:filters.rooms?{gte:filters.rooms}:undefined,furnishing:filters.furnishing,ownerProfile:{user:ownerApproved('PROPERTY_OWNER')},images:{some:{}},OR:q?searchVariants(q).flatMap((v)=>[{title:contains(v)},{area:contains(v)},{description:contains(v)}]):undefined},include:{images:img,ownerProfile:{select:{userId:true,contactWhatsapp:true,whatsappVisible:true}}}});
    const homeVerified=await verifiedProviders(prisma,rows.map(r=>r.ownerProfile.userId));
    items=rows.map(r=>({id:r.id,title:r.title,titleEn:r.titleEn??null,description:r.description,descriptionEn:r.descriptionEn??null,area:r.area,kind:r.propertyType,price:r.monthlyRent.toFixed(2),images:r.images.map(x=>x.url),features:r.amenities,extras:{city:r.city,near:r.nearUniversity,rooms:r.rooms,bathrooms:r.bathrooms,areaSqm:r.areaSqm?.toString()??null,furnishing:r.furnishing,distanceKm:distanceKm(r.latitude,r.longitude),lat:r.latitude?Number(r.latitude):null,lng:r.longitude?Number(r.longitude):null,availableFrom:r.availableFrom?r.availableFrom.toISOString().slice(0,10):null,availableUntil:r.availableUntil?r.availableUntil.toISOString().slice(0,10):null,capacity:r.capacity,deposit:r.deposit?r.deposit.toFixed(2):null,billsIncluded:r.billsIncluded,gender:r.gender,houseRules:r.houseRules,cancellationPolicy:r.cancellationPolicy,blockedDates:r.blockedDates.map(d=>d.toISOString().slice(0,10)),demo:r.id.startsWith('demo-'),verified:homeVerified.has(r.ownerProfile.userId),whatsapp:r.ownerProfile.whatsappVisible?whatsappDigits(r.ownerProfile.contactWhatsapp):null}}));
    if(filters.sort==='near') items.sort((a,b)=>Number((a.extras as Record<string,unknown>).distanceKm ?? 9999)-Number((b.extras as Record<string,unknown>).distanceKm ?? 9999));
  } else {
    const rows=await prisma.rideTrip.findMany({skip,take,orderBy:[{departAt:'asc'},{id:'asc'}],where:{id,status:'PUBLISHED',publishedAt:{lte:now},departAt:{...((filters.date)?dayBounds(filters.date):{}),gt:now},seatsBooked:{lt:prisma.rideTrip.fields.seatsTotal},seatPrice:price,
      originLabel:filters.start?contains(filters.start):undefined,destinationLabel:filters.end?contains(filters.end):undefined,vehicle:{status:'VERIFIED'},driverProfile:{user:ownerApproved('DRIVER')},OR:q?searchVariants(q).flatMap((v)=>[{originLabel:contains(v)},{destinationLabel:contains(v)}]):undefined},
      include:{vehicle:{select:{make:true,model:true,plateNumber:true,color:true,photoUrl:true}},driverProfile:{select:{userId:true,contactWhatsapp:true,whatsappVisible:true,user:{select:{fullName:true,fullNameEn:true,avatarUrl:true,phone:true}}}}}});
    const rideVerified=await verifiedProviders(prisma,rows.map(r=>r.driverProfile.userId));
    /* The rides this student already holds a seat on. The public listing keeps
       the shortened name for everyone else; a student who is meeting this
       driver gets the name he will look for at the pickup point. */
    const mine = viewerId
      ? new Set((await prisma.rideBooking.findMany({
          where: { studentId: viewerId, tripId: { in: rows.map((r) => r.id) }, status: { notIn: ['REJECTED', 'CANCELLED_BY_STUDENT', 'CANCELLED_BY_DRIVER'] } },
          select: { tripId: true },
        })).map((b) => b.tripId))
      : new Set<string>();
    const driverNameOf = (r: (typeof rows)[number]) =>
      mine.has(r.id)
        ? (filters.locale === 'en' ? (r.driverProfile.user.fullNameEn ?? r.driverProfile.user.fullName) : r.driverProfile.user.fullName)
        : publicName(filters.locale==='en'?(r.driverProfile.user.fullNameEn??r.driverProfile.user.fullName):r.driverProfile.user.fullName);
    items=rows.filter(r=>!filters.seats||r.seatsTotal-r.seatsBooked>=filters.seats).map(r=>({id:r.id,title:r.originLabel,description:r.description,kind:'RIDE',price:r.seatPrice.toFixed(2),provider:driverNameOf(r),images:[],extras:{destination:r.destinationLabel,departure:r.departAt.toISOString(),available:r.seatsTotal-r.seatsBooked,vehicle:`${r.vehicle.make} ${r.vehicle.model}`,plate:publicPlate(r.vehicle.plateNumber),color:r.vehicle.color,/* A stock picture of some car is not this car: the demo photos are a mix offilters.locale==='en'?(r.driverProfile.user.fullNameEn??r.driverProfile.user.fullName):r.driverProfile.user.fullName),images:[],extras:{destination:r.destinationLabel,departure:r.departAt.toISOString(),available:r.seatsTotal-r.seatsBooked,vehicle:`${r.vehicle.make} ${r.vehicle.model}`,plate:publicPlate(r.vehicle.plateNumber),color:r.vehicle.color,/* A stock picture of some car is not this car: the demo photos are a mix of
       makes and the row says «تويوتا كورولا أبيض», so a student was shown a BMW
       as the ride he booked. Only a photo the driver uploaded is his car
       (owner, 25 Dec 2026). */
      vehiclePhoto:(r.vehicle.photoUrl&&!r.vehicle.photoUrl.startsWith('/img/demo/'))?r.vehicle.photoUrl:null,driverPhoto:r.driverProfile.user.avatarUrl??null,driverId:r.driverProfileId,
      /* The number the driver chose to show, so a seat can be booked with one
         tap instead of a form nobody reads (owner, 25 Dec 2026). */
      /* The number the student calls: the one the driver published for his
         rides, or the one on his account when he published none. A ride page
         that says «السواق مش ناشر رقمه» leaves the student with no way to ask
         where the car is (owner, 25 Dec 2026). */
      whatsapp:r.driverProfile.whatsappVisible?whatsappDigits(r.driverProfile.contactWhatsapp??r.driverProfile.user.phone??null):null,
      phone:r.driverProfile.whatsappVisible?(r.driverProfile.contactWhatsapp??r.driverProfile.user.phone??null):null,
      demo:r.id.startsWith('demo-'),verified:rideVerified.has(r.driverProfile.userId)}}));
  }
  /* A single listing also carries the market beside it, so a price that is out
     of line is said out loud on its own page (owner, 25 Dec 2026). */
  if (id && items.length === 1) {
    const check = await priceCheck(prisma, service, items[0]!);
    if (check) items[0] = { ...items[0]!, extras: { ...items[0]!.extras, priceCheck: check } } as CatalogRecord;
  }

  /* One picture, one card. Two listings that point at the same file read as one
     listing copied twice, which is exactly what makes a catalogue look like a
     template (owner, 22 Dec 2026). The rule holds even if two rows are given
     the same photo, so no page can repeat one. */
  if (service !== 'transport') {
    /* Variety is worth having, but not at the cost of a card. Nothing is dropped
       any more: the first two listings that use a picture keep their place, and
       any further listing with the same picture follows the rest of the page, so
       the count on the page is the count of published listings (owner, 22 Dec
       2026). A picture is never swapped between kinds: the photo stays the one
       the listing owns. */
    const seen = new Map<string, number>();
    const kept: CatalogRecord[] = [];
    const later: CatalogRecord[] = [];
    for (const item of items) {
      const picture = item.images[0];
      if (!picture) { kept.push(item); continue; }
      const used = seen.get(picture) ?? 0;
      seen.set(picture, used + 1);
      (used < 2 ? kept : later).push(item);
    }
    items = [...kept, ...later];
  }
  if (id && items[0] && service === 'housing') {
    /* The times the owner opened for a visit, so the student picks one instead
       of naming a time nobody agreed to. */
    const slots = await prisma.viewingSlot.findMany({
      where: { propertyId: id, status: 'OPEN', startsAt: { gt: new Date() } },
      orderBy: { startsAt: 'asc' },
      take: 12,
      select: { id: true, startsAt: true, endsAt: true },
    });
    (items[0].extras as Record<string, unknown>).viewingSlots = slots.map((slot) => ({
      id: slot.id,
      startsAt: slot.startsAt.toISOString(),
      endsAt: slot.endsAt.toISOString(),
    }));
  }
  /* The number under a card: the average of its published reviews, counted over
     every review rather than the page of twenty the screen shows (owner, 23 Dec
     2026). One query per service, not one per card. */
  if (!id && items.length > 0) {
    const type = {offers:'OFFER','study-spots':'STUDY_SPOT',housing:'PROPERTY',transport:'TRIP'} as const;
    const ids = items.map((item) => item.id);
    const rows = await prisma.review.groupBy({
      by: ['targetId'],
      where: { targetType: type[service], targetId: { in: ids }, status: 'PUBLISHED' },
      _avg: { rating: true },
      _count: true,
    });
    const byId = new Map(rows.map((row) => [row.targetId, row]));
    for (const item of items) {
      const found = byId.get(item.id);
      if (found && found._avg.rating !== null) item.rating = { average: found._avg.rating, count: found._count };
    }
  }
  if (id && items[0]) {
    const targetType = {offers:'OFFER','study-spots':'STUDY_SPOT',housing:'PROPERTY',transport:'TRIP'} as const;
    const aggregate = await prisma.review.aggregate({where:{targetId:id,targetType:targetType[service],status:'PUBLISHED'},_count:true,_avg:{rating:true}});
    if (aggregate._avg.rating !== null) items[0].rating={average:aggregate._avg.rating,count:aggregate._count};
  }
  return {items:items.slice(0,limit),hasMore:items.length>limit,page};
}
