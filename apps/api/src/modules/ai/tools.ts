/**
 * The assistant's hands.
 *
 * Every answer that names a flat, a ride, an offer or a place has to come from
 * one of these functions, which read the platform's own tables. The model is
 * never asked what it knows about Tanta: it is asked to call a tool, and the
 * rows that come back are what it is allowed to talk about.
 */
import type { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { cairoLabel, searchVariants } from '../../lib/arabic.js';

export type ToolContext = {
  prisma: PrismaClient;
  userId: string | null;
  role: string | null;
};

export type ToolResult = {
  rows: unknown[];
  /** True when the strict search found nothing and a wider one found something. */
  relaxed?: boolean;
  note?: string;
};

export type ToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  /** A write needs an account and is refused without one. */
  needsUser?: boolean;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;
};

const str = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
};
const num = (value: unknown): number | undefined => {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};
const money = (value: { toFixed(digits: number): string } | null): string | null =>
  value ? value.toFixed(2) : null;
/** Every spelling of a place, as an OR of `contains` tests. */
const spellings = (value: string) =>
  searchVariants(value).map((variant) => ({ contains: variant, mode: 'insensitive' as const }));

const dayBounds = (date?: string): { gte: Date; lt: Date } | null => {
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00+02:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return { gte: parsed, lt: new Date(parsed.getTime() + 24 * 60 * 60 * 1000) };
};

export const TOOLS: ToolDefinition[] = [
  {
    name: 'search_properties',
    description:
      'Search published housing in Tanta — سكن، شقة، أوضة، إيجار. Use it for any question about a flat, a room or rent. Returns the real title, area, monthly rent and id.',
    parameters: {
      type: 'object',
      properties: {
        area: { type: 'string', description: 'Neighbourhood in Tanta, for example سيدي عبد الله or البحر' },
        minPrice: { type: 'number', description: 'Lowest monthly rent in EGP' },
        maxPrice: { type: 'number', description: 'Highest monthly rent in EGP' },
        rooms: { type: 'number', description: 'Minimum number of rooms' },
        near: { type: 'boolean', description: 'True when the student wants a place close to the university' },
        query: { type: 'string', description: 'Any word the tenant used, to match the title or description' },
      },
    },
    async run(args, ctx) {
      const live = { status: 'AVAILABLE' as const, publishedAt: { lte: new Date() } };
      const shape = (row: { id: string; title: string; area: string; monthlyRent: { toFixed(d: number): string }; rooms: number | null; furnishing: string | null; nearUniversity?: boolean }) => ({
        id: row.id,
        title: row.title,
        area: row.area,
        rentPerMonth: money(row.monthlyRent),
        rooms: row.rooms,
        furnishing: row.furnishing,
        nearUniversity: row.nearUniversity ?? false,
        page: `/housing/${row.id}`,
      });
      const select = { id: true, title: true, area: true, monthlyRent: true, rooms: true, furnishing: true, nearUniversity: true } as const;

      const strict = await ctx.prisma.property.findMany({
        where: {
          ...live,
          monthlyRent: {
            ...(num(args.minPrice) ? { gte: num(args.minPrice) } : {}),
            ...(num(args.maxPrice) ? { lte: num(args.maxPrice) } : {}),
          },
          rooms: num(args.rooms) ? { gte: num(args.rooms) } : undefined,
          nearUniversity: args.near === true ? true : undefined,
          area: str(args.area) ? { contains: str(args.area), mode: 'insensitive' } : undefined,
          ...(str(args.query)
            ? {
                OR: [
                  { title: { contains: str(args.query), mode: 'insensitive' as const } },
                  { description: { contains: str(args.query), mode: 'insensitive' as const } },
                  { area: { contains: str(args.query), mode: 'insensitive' as const } },
                ],
              }
            : {}),
        },
        orderBy: [{ publishedAt: 'desc' }],
        take: 5,
        select,
      });
      if (strict.length) return { rows: strict.map(shape) };

      /* Nothing matched exactly. A student with 2000 pounds and a flat at 1600
         is not a student with no options, so the search widens: the price stays
         the anchor and the words are dropped. It never returns an empty list
         while the table has something live in it. */
      const maxPrice = num(args.maxPrice);
      const relaxed = await ctx.prisma.property.findMany({
        where: {
          ...live,
          ...(maxPrice ? { monthlyRent: { lte: Math.round(maxPrice * 1.5) } } : {}),
        },
        orderBy: maxPrice ? [{ monthlyRent: 'desc' }] : [{ monthlyRent: 'asc' }],
        take: 3,
        select,
      });
      if (relaxed.length) {
        return {
          rows: relaxed.map(shape),
          relaxed: true,
          note: 'Nothing matched every filter. These are the closest live units by price.',
        };
      }
      const cheapest = await ctx.prisma.property.findMany({
        where: live,
        orderBy: [{ monthlyRent: 'asc' }],
        take: 3,
        select,
      });
      return {
        rows: cheapest.map(shape),
        relaxed: cheapest.length > 0,
        note: cheapest.length ? 'Nothing matched. These are the cheapest live units.' : 'The housing table has no live unit at all.',
      };
    },
  },
  {
    name: 'search_rides',
    description:
      'Search published rides with free seats — رحلات، توصيل، مواصلات. Use it for any question about getting somewhere. Returns origin, destination, departure time, seat price and id.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Pickup point, for example طنطا' },
        to: { type: 'string', description: 'Destination, for example القاهرة' },
        date: { type: 'string', description: 'Day as YYYY-MM-DD, Cairo time' },
        maxPrice: { type: 'number', description: 'Highest seat price in EGP' },
      },
    },
    async run(args, ctx) {
      const day = dayBounds(str(args.date));
      const rows = await ctx.prisma.rideTrip.findMany({
        where: {
          status: 'PUBLISHED',
          publishedAt: { lte: new Date() },
          departAt: day ?? { gt: new Date() },
          seatsBooked: { lt: ctx.prisma.rideTrip.fields.seatsTotal },
          seatPrice: num(args.maxPrice) ? { lte: num(args.maxPrice) } : undefined,
          /* "الأسكندرية" typed with a hamza, or "اسكندرية" without: both are
             the same ride, so the match is made on every spelling. */
          AND: [
            ...(str(args.from) ? [{ OR: spellings(str(args.from)!).map((c) => ({ originLabel: c })) }] : []),
            ...(str(args.to) ? [{ OR: spellings(str(args.to)!).map((c) => ({ destinationLabel: c })) }] : []),
          ],
        },
        orderBy: [{ departAt: 'asc' }],
        take: 5,
        select: { id: true, originLabel: true, destinationLabel: true, departAt: true, seatPrice: true, seatsTotal: true, seatsBooked: true },
      });
      const shape = (row: { id: string; originLabel: string; destinationLabel: string; departAt: Date; seatPrice: { toFixed(d: number): string }; seatsTotal: number; seatsBooked: number }) => ({
        id: row.id,
        from: row.originLabel,
        to: row.destinationLabel,
        departsAt: cairoLabel(row.departAt),
        departsAtIso: row.departAt.toISOString(),
        seatPrice: money(row.seatPrice),
        seatsFree: row.seatsTotal - row.seatsBooked,
        page: `/transport/${row.id}`,
      });
      if (rows.length) return { rows: rows.map(shape) };

      /* The same rule as housing: a ride on another day, or from the next
         square over, is still an answer. Only an empty table is "nothing". */
      const nearby = await ctx.prisma.rideTrip.findMany({
        where: {
          status: 'PUBLISHED',
          publishedAt: { lte: new Date() },
          departAt: { gt: new Date() },
          seatsBooked: { lt: ctx.prisma.rideTrip.fields.seatsTotal },
        },
        orderBy: [{ departAt: 'asc' }],
        take: 3,
        select: { id: true, originLabel: true, destinationLabel: true, departAt: true, seatPrice: true, seatsTotal: true, seatsBooked: true },
      });
      return {
        rows: nearby.map(shape),
        relaxed: nearby.length > 0,
        note: nearby.length ? 'Nothing matched that day or route exactly. These are the next rides going out.' : 'There is no live ride at all.',
      };
    },
  },
  {
    name: 'search_offers',
    description:
      'Search live food offers and student discounts — أكل، عرض، خصم، مطعم، كافيه. Use it for any question about eating or a discount.',
    parameters: {
      type: 'object',
      properties: {
        restaurant: { type: 'string', description: 'Shop or restaurant name' },
        maxPrice: { type: 'number', description: 'Highest price in EGP' },
        query: { type: 'string', description: 'Any word the student used' },
      },
    },
    async run(args, ctx) {
      const rows = await ctx.prisma.offer.findMany({
        where: {
          status: 'APPROVED',
          startsAt: { lte: new Date() },
          endsAt: { gt: new Date() },
          price: num(args.maxPrice) ? { lte: num(args.maxPrice) } : undefined,
          ...(str(args.restaurant) ? { restaurant: { name: { contains: str(args.restaurant), mode: 'insensitive' as const } } } : {}),
          ...(str(args.query)
            ? {
                OR: [
                  { title: { contains: str(args.query), mode: 'insensitive' as const } },
                  { description: { contains: str(args.query), mode: 'insensitive' as const } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 5,
        select: { id: true, title: true, price: true, discountType: true, discountValue: true, restaurant: { select: { name: true } } },
      });
      const shape = (row: { id: string; title: string; price: { toFixed(d: number): string } | null; discountType: string; discountValue: { toString(): string } | null; restaurant: { name: string } | null }) => ({
        id: row.id,
        title: row.title,
        shop: row.restaurant?.name ?? null,
        price: money(row.price),
        discount: row.discountType === 'NONE' ? null : `${row.discountType} ${row.discountValue?.toString() ?? ''}`.trim(),
        page: `/offers/${row.id}`,
      });
      if (rows.length) return { rows: rows.map(shape) };

      const live = { status: 'APPROVED' as const, startsAt: { lte: new Date() }, endsAt: { gt: new Date() } };
      const select = { id: true, title: true, price: true, discountType: true, discountValue: true, restaurant: { select: { name: true } } } as const;
      const nearest = await ctx.prisma.offer.findMany({ where: live, orderBy: [{ price: 'asc' }], take: 3, select });
      return {
        rows: nearest.map(shape),
        relaxed: nearest.length > 0,
        note: nearest.length ? 'Nothing matched that shop or word exactly. These are the cheapest live offers.' : 'There is no live offer at all.',
      };
    },
  },
  {
    name: 'search_study_spots',
    description: 'Search published study places — مكان للمذاكرة، هادي، واي فاي. Use it for any question about somewhere to study.',
    parameters: {
      type: 'object',
      properties: {
        area: { type: 'string', description: 'Neighbourhood in Tanta' },
        query: { type: 'string', description: 'Any word the student used' },
      },
    },
    async run(args, ctx) {
      const rows = await ctx.prisma.studySpot.findMany({
        where: {
          status: 'PUBLISHED',
          ...(str(args.area) ? { OR: spellings(str(args.area)!).map((c) => ({ area: c })) } : {}),
          ...(str(args.query)
            ? {
                OR: spellings(str(args.query)!).flatMap((c) => [{ name: c }, { description: c }]),
              }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 5,
        select: { id: true, name: true, area: true, priceFrom: true, wifi: true, quiet: true },
      });
      const shape = (row: { id: string; name: string; area: string; priceFrom: { toFixed(d: number): string } | null; wifi: boolean; quiet: boolean }) => ({
        id: row.id,
        name: row.name,
        area: row.area,
        priceFrom: money(row.priceFrom),
        wifi: row.wifi,
        quiet: row.quiet,
        page: `/study-spots/${row.id}`,
        /* There is no booking at a study place: the student takes a discount
           card with a code and shows it at the counter (owner, 25 Dec 2026). */
        discountCard: `/study-spots/${row.id}/pass`,
      });
      if (rows.length) return { rows: rows.map(shape) };

      const nearest = await ctx.prisma.studySpot.findMany({
        where: { status: 'PUBLISHED' },
        orderBy: [{ priceFrom: 'asc' }],
        take: 3,
        select: { id: true, name: true, area: true, priceFrom: true, wifi: true, quiet: true },
      });
      return {
        rows: nearest.map(shape),
        relaxed: nearest.length > 0,
        note: nearest.length ? 'Nothing matched that area or word exactly. These are the cheapest published places.' : 'No study place is published.',
      };
    },
  },
  {
    name: 'file_complaint',
    description:
      'Open a complaint for the support desk. Use it only when the student says something went wrong and wants it recorded. It creates a real complaint row and returns its reference.',
    needsUser: true,
    parameters: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'One line saying what the problem is' },
        body: { type: 'string', description: 'What happened, in the student\'s own words' },
      },
      required: ['subject', 'body'],
    },
    async run(args, ctx) {
      const subject = str(args.subject) ?? 'بلاغ من المساعد';
      const body = str(args.body) ?? subject;
      const complaint = await ctx.prisma.complaint.create({
        data: {
          reference: `SAHL-C-${randomBytes(6).toString('hex').toUpperCase()}`,
          reporterId: ctx.userId as string,
          targetType: 'OTHER',
          category: 'ASSISTANT',
          description: `${subject}\n\n${body}`,
          status: 'OPEN',
        },
        select: { reference: true, status: true },
      });
      return { rows: [{ reference: complaint.reference, status: complaint.status }] };
    },
  },
  {
    name: 'get_my_orders',
    description: 'The signed-in student\'s own food orders, newest first. Use it when they ask about an order they placed.',
    needsUser: true,
    parameters: { type: 'object', properties: {} },
    async run(_args, ctx) {
      const rows = await ctx.prisma.order.findMany({
        where: { studentId: ctx.userId as string },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { reference: true, status: true, total: true, createdAt: true, restaurant: { select: { name: true } } },
      });
      return {
        rows: rows.map((row) => ({
          reference: row.reference,
          shop: row.restaurant?.name ?? null,
          status: row.status,
          total: money(row.total),
          placedAt: row.createdAt.toISOString(),
        })),
      };
    },
  },
];

export function toolByName(name: string): ToolDefinition | undefined {
  return TOOLS.find((tool) => tool.name === name);
}

/** The declaration shape both providers accept. */
export function toolDeclarations(): Array<{ name: string; description: string; parameters: Record<string, unknown> }> {
  return TOOLS.map(({ name, description, parameters }) => ({ name, description, parameters }));
}
