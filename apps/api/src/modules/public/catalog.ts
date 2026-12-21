import { Prisma, type PrismaClient } from '@prisma/client';
import { SERVICES, type CatalogRecord, type CatalogResults } from '@sahl/shared';
import { z } from 'zod';
import { priceBefore } from './public.service.js';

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
}).refine(v => !v.min || !v.max || new Prisma.Decimal(v.min).lte(v.max), {message:'Minimum exceeds maximum'});

type Service = z.infer<typeof serviceSchema>;
type Filters = z.infer<typeof catalogSchema>;
const limit = 18;
const contains = (s: string) => ({contains: s, mode: 'insensitive' as const});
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
export async function loadCatalog(prisma: PrismaClient, service: Service, filters: Filters, id?: string): Promise<CatalogResults> {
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
    const rows = await prisma.offer.findMany({skip,take,orderBy:[{endsAt:'asc'},{id:'asc'}],where:{id,status:'APPROVED',approvedAt:{not:null},approvedBy:{role:'ADMIN'},startsAt:{lte:now},endsAt:{gt:now},kind:parsedKind.data,area:areaMatch,price,category:category?{slug:category}:undefined,
      restaurant:{isActive:true,verificationStatus:'VERIFIED',owner:{status:'ACTIVE',deletedAt:null}},
      AND:[{OR:[{kind:'STUDENT_DISCOUNT'},{quantityAvailable:{gt:0}}]}, ...(q ? [{OR:[{title:contains(q)},{titleEn:contains(q)},{restaurant:{name:contains(q)}},{description:contains(q)}]}] : [])]},include:{restaurant:{select:{name:true,nameEn:true,logoUrl:true,_count:{select:{tables:true}}}},category:{select:{nameAr:true,nameEn:true}}}});
    items=rows.map(r=>({id:r.id,title:r.title,titleEn:r.titleEn,description:r.description,descriptionEn:r.descriptionEn,area:r.area,price:optionalMoney(r.price),provider:r.restaurant?.name,providerEn:r.restaurant?.nameEn??null,kind:r.kind,images:r.imageUrl?[r.imageUrl]:(r.restaurant?.logoUrl?[r.restaurant.logoUrl]:[]),extras:{category:r.category?.[filters.locale==='ar'?'nameAr':'nameEn']??null,endsAt:r.endsAt.toISOString(),code:null,terms:r.terms,discountType:r.discountType,discount:r.discountValue?.toFixed(2)??null,priceBefore:priceBefore(r.price,r.discountType,r.discountValue),pickup:r.pickupEnabled,delivery:r.deliveryEnabled,deliveryFee:optionalMoney(r.deliveryFee)??null,minutes:r.preparationMinutes,quantity:r.quantityAvailable,restaurantId:r.restaurantId??null,bookable:(r.restaurant?._count?.tables??0)>0}}));
  } else if(service === 'study-spots') {
    const category = keys.study.safeParse(kind);
    if (kind && !category.success) return {items:[],hasMore:false,page};
    const rows=await prisma.studySpot.findMany({skip,take,orderBy:[{createdAt:'desc'},{id:'asc'}],where:{id,status:'PUBLISHED',category:category.data,area:areaMatch,priceFrom:price,nearUniversity:filters.campus?true:undefined,wifi:filters.wifi?true:undefined,powerOutlets:filters.power?true:undefined,quiet:filters.quiet?true:undefined,OR:q?[{name:contains(q)},{area:contains(q)},{description:contains(q)},{addressLine:contains(q)}]:undefined},include:{images:img,openingHours:true}});
    items=rows.map(r=>({id:r.id,title:r.name,titleEn:r.nameEn??null,description:r.description,area:r.area,kind:r.category,price:optionalMoney(r.priceFrom),images:r.images.map(x=>x.url),coordinates:coordinates(r.latitude,r.longitude),features:r.amenities,hours:r.openingHours.map(({day,opensMinute,closesMinute,isClosed})=>({day,opensMinute,closesMinute,isClosed})),extras:{address:r.addressLine,wifi:r.wifi,power:r.powerOutlets,quiet:r.quiet,near:r.nearUniversity,priceNote:r.priceNote}}));
  } else if(service === 'housing') {
    const category = keys.property.safeParse(kind);
    if (kind && !category.success) return {items:[],hasMore:false,page};
    const rows=await prisma.property.findMany({skip,take,orderBy:[{publishedAt:'desc'},{id:'asc'}],where:{id,status:'AVAILABLE',publishedAt:{lte:now},propertyType:category.data,area:areaMatch,monthlyRent:price,nearUniversity:filters.campus?true:undefined,rooms:filters.rooms?{gte:filters.rooms}:undefined,furnishing:filters.furnishing,ownerProfile:{user:ownerApproved('PROPERTY_OWNER')},OR:q?[{title:contains(q)},{area:contains(q)},{description:contains(q)}]:undefined},include:{images:img,ownerProfile:{select:{contactWhatsapp:true,whatsappVisible:true}}}});
    items=rows.map(r=>({id:r.id,title:r.title,titleEn:r.titleEn??null,description:r.description,descriptionEn:r.descriptionEn??null,area:r.area,kind:r.propertyType,price:r.monthlyRent.toFixed(2),images:r.images.map(x=>x.url),features:r.amenities,extras:{city:r.city,near:r.nearUniversity,rooms:r.rooms,bathrooms:r.bathrooms,areaSqm:r.areaSqm?.toString()??null,furnishing:r.furnishing,verified:true,whatsapp:r.ownerProfile.whatsappVisible?r.ownerProfile.contactWhatsapp??null:null}}));
  } else {
    const rows=await prisma.rideTrip.findMany({skip,take,orderBy:[{departAt:'asc'},{id:'asc'}],where:{id,status:'PUBLISHED',publishedAt:{lte:now},departAt:{...((filters.date)?dayBounds(filters.date):{}),gt:now},seatsBooked:{lt:prisma.rideTrip.fields.seatsTotal},seatPrice:price,
      originLabel:filters.start?contains(filters.start):undefined,destinationLabel:filters.end?contains(filters.end):undefined,vehicle:{status:'VERIFIED'},driverProfile:{user:ownerApproved('DRIVER')},OR:q?[{originLabel:contains(q)},{destinationLabel:contains(q)}]:undefined},
      include:{vehicle:{select:{make:true,model:true,plateNumber:true,color:true}},driverProfile:{select:{user:{select:{fullName:true,fullNameEn:true,avatarUrl:true}}}}}});
    items=rows.filter(r=>!filters.seats||r.seatsTotal-r.seatsBooked>=filters.seats).map(r=>({id:r.id,title:r.originLabel,description:r.description,kind:'RIDE',price:r.seatPrice.toFixed(2),provider:(filters.locale==='en'?(r.driverProfile.user.fullNameEn??r.driverProfile.user.fullName):r.driverProfile.user.fullName),images:[],extras:{destination:r.destinationLabel,departure:r.departAt.toISOString(),available:r.seatsTotal-r.seatsBooked,vehicle:`${r.vehicle.make} ${r.vehicle.model}`,plate:r.vehicle.plateNumber,color:r.vehicle.color,driverPhoto:r.driverProfile.user.avatarUrl??null,driverId:r.driverProfileId,verified:true}}));
  }
  if (id && items[0]) {
    const targetType = {offers:'OFFER','study-spots':'STUDY_SPOT',housing:'PROPERTY',transport:'TRIP'} as const;
    const aggregate = await prisma.review.aggregate({where:{targetId:id,targetType:targetType[service],status:'PUBLISHED'},_count:true,_avg:{rating:true}});
    if (aggregate._avg.rating !== null) items[0].rating={average:aggregate._avg.rating,count:aggregate._count};
  }
  return {items:items.slice(0,limit),hasMore:items.length>limit,page};
}
