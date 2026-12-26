import { Router } from 'express';
import { SERVICE_CATALOGUE } from '@sahl/shared';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';
import { loadPublicHome } from './public.service.js';

export const publicRouter: Router = Router();

/** The service catalogue is static configuration, so it needs no database. */
/* The few numbers a page needs before it can render a price honestly. One
   place sets them; every page reads the same value (owner, 23 Dec 2026). */
publicRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    const rows = prisma
      ? await prisma.platformSetting.findMany({ where: { key: { in: ['student_discount_percent'] } } })
      : [];
    const percent = Number(rows.find((row) => row.key === 'student_discount_percent')?.value ?? 10);
    sendData(res, { studentDiscountPercent: Number.isFinite(percent) && percent >= 0 && percent <= 90 ? percent : 10 });
  }),
);

publicRouter.get('/services', (_req, res) => {
  sendData(res, { services: SERVICE_CATALOGUE });
});

/**
 * Everything the public home page shows. It is answered from the live database
 * only; without a configured database the route fails honestly with 503 instead
 * of serving sample listings.
 */
publicRouter.get(
  '/home',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();

    try {
      const home = await loadPublicHome(prisma);
      res.setHeader('cache-control', 'no-store');
      sendData(res, home);
    } catch {
      logger.error('public_home_failed', {
        requestId: String(res.locals.requestId ?? ''),
      });
      throw HttpError.databaseUnavailable();
    }
  }),
);

import { z } from 'zod';
import { sensitiveLimit } from '../../lib/rate-limit.js';
import { catalogSchema, serviceSchema, countCatalog, loadCatalog } from './catalog.js';

/**
 * The bytes of an uploaded image. Public on purpose: it is a photo of a flat or
 * a shop, and the id is unguessable. Cached hard because an image never changes.
 */
publicRouter.get(
  '/images/:imageId',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const image = await prisma.imageAsset.findUnique({
      where: { id: String(req.params.imageId) },
      select: { data: true, mimeType: true, sizeBytes: true },
    });
    if (!image) throw HttpError.notFound('That image does not exist.');
    res.setHeader('Content-Type', image.mimeType);
    res.setHeader('Content-Length', String(image.sizeBytes));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.end(Buffer.from(image.data));
  }),
);

publicRouter.get('/catalog/:service{/:id}', asyncHandler(async (req, res) => {
  const service = serviceSchema.safeParse(req.params.service);
  if (!service.success) throw HttpError.notFound();
  /* A listing id, which is a cuid — or the id of a seeded demo listing, and
     those carry hyphens (`demo-flat-club`). The strict alphanumeric pattern
     answered 422 for every demo listing, so none of them had a detail page. */
  const id = z.string().regex(/^[a-z0-9][a-z0-9-]{5,40}$/i).optional().parse(req.params.id);
  const filters = catalogSchema.parse(req.query);
  const prisma = getPrisma();
  if (!prisma) throw HttpError.databaseNotConfigured();
  let result;
  try { result = await loadCatalog(prisma, service.data, filters, id, req.auth?.userId ?? null); }
  catch { throw HttpError.databaseUnavailable(); }
  if (id && !result.items[0]) throw HttpError.notFound();
  res.setHeader('Cache-Control','no-store');
  /* The page holds at most one screenful; the heading says how many there are in
     all, counted by the same function the front page uses, so the two numbers are
     the same number (review, 23 Dec 2026). */
  if (id) sendData(res, result.items[0]);
  else {
    const total = await countCatalog(prisma, service.data).catch(() => result.items.length);
    sendData(res, { ...result, total });
  }
}));

/**
 * One search over everything published. Each service answers through the same
 * catalogue loader the service page uses, so a result can never be something
 * the service page would refuse to show.
 */
publicRouter.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = z.string().trim().min(2).max(100).parse(req.query.q);
    const locale = z.enum(['ar', 'en']).default('ar').parse(req.query.locale);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const services = ['housing', 'transport', 'study-spots', 'offers'] as const;
    const groups: Array<{ service: string; items: unknown[] }> = [];
    try {
      for (const service of services) {
        const result = await loadCatalog(prisma, service, { q, page: 1, locale } as never);
        if (result.items.length > 0) groups.push({ service, items: result.items.slice(0, 6) });
      }
    } catch {
      throw HttpError.databaseUnavailable();
    }
    res.setHeader('Cache-Control', 'no-store');
    sendData(res, { query: q, groups });
  }),
);

const contactSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.email().max(254),
  /* Optional, and only an Egyptian mobile when it is there. */
  phone: z.string().trim().regex(/^\+20(10|11|12|15)\d{8}$/).optional(),
  topic: z.enum(['COMPLAINT', 'GENERAL', 'SUPPORT', 'PARTNERSHIP', 'PRIVACY', 'SUGGESTION']),
  message: z.string().trim().min(20).max(2000),
  website: z.literal('').optional(),
  restaurantId: z.string().trim().min(1).max(40).optional().nullable(),
}).strict();
publicRouter.post('/contact', sensitiveLimit({ windowMs: 60 * 60_000, limit: 3, name: 'contact' }), asyncHandler(async (req,res) => {
  if (req.get('sec-fetch-site') === 'cross-site') throw new HttpError(403,'FORBIDDEN','Cross-site requests are not permitted.');
  if (!req.is('application/json')) throw HttpError.validation(null);
  const {website: _website,restaurantId,...data}=contactSchema.parse(req.body);
  const prisma=getPrisma();
  if(!prisma) throw HttpError.databaseNotConfigured();
  /* The place the message is about is the one the form was opened from, and
     it has to be a real place: a made-up id would hide the message from
     everyone. No id means a general message that only the admin sees. */
  let about: string | null = null;
  if (restaurantId) {
    const place = await prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } });
    about = place?.id ?? null;
  }
  let created: { id: string; createdAt: Date };
  try { created = await prisma.contactMessage.create({ data: { ...data, restaurantId: about }, select: { id: true, createdAt: true } }); }
  catch { throw HttpError.databaseUnavailable(); }
  /* The reference is the row's own id, so the number a person is given is a
     number the desk can find: no second column, nothing to keep in step. */
  const reference = `SAHL-C-${created.id.slice(-8).toUpperCase()}`;
  sendData(res, { received: true, reference, createdAt: created.createdAt.toISOString() }, 201);
}));

/**
 * The cafes that take a SAHL code. A cafe is public only when it is verified,
 * active, and has an approved offer running right now, so the page can never
 * show a cafe a student could not actually use.
 */
publicRouter.get(
  '/cafes',
  asyncHandler(async (_req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const now = new Date();
    const rows = await prisma.restaurant.findMany({
      where: {
        businessType: 'CAFE',
        isActive: true,
        verificationStatus: 'VERIFIED',
        /* A cafe is a picture before it is a discount: one with no logo is not
           listed until it has one. */
        logoUrl: { not: null },
        offers: { some: { status: 'APPROVED', startsAt: { lte: now }, endsAt: { gt: now } } },
      },
      orderBy: { name: 'asc' },
      select: {
        id: true, name: true, nameEn: true, area: true, addressLine: true, logoUrl: true, phone: true,
        offers: {
          where: { status: 'APPROVED', startsAt: { lte: now }, endsAt: { gt: now } },
          orderBy: { discountValue: 'desc' },
          take: 1,
          select: { id: true, title: true, titleEn: true, discountType: true, discountValue: true, price: true, originalPrice: true, terms: true, endsAt: true },
        },
      },
    });
    /* One picture, one cafe: the same file on two rows reads as one cafe listed
       twice (owner, 22 Dec 2026). */
    const seenLogos = new Set<string>();
    const listed = rows.filter((row) => {
      if (!row.logoUrl) return false;
      if (seenLogos.has(row.logoUrl)) return false;
      seenLogos.add(row.logoUrl);
      return true;
    });
    sendData(res, {
      cafes: listed.map((row) => {
        const offer = row.offers[0];
        return {
          id: row.id,
          name: row.name,
          nameEn: row.nameEn,
          area: row.area,
          address: row.addressLine,
          logoUrl: row.logoUrl,
          phone: row.phone,
          offer: offer
            ? {
                id: offer.id,
                title: offer.title,
                titleEn: offer.titleEn,
                discountType: offer.discountType,
                discountValue: offer.discountValue?.toFixed(2) ?? null,
                price: offer.price?.toFixed(2) ?? null,
                originalPrice: offer.originalPrice === null || offer.originalPrice === undefined ? null : offer.originalPrice.toFixed(2),
                terms: offer.terms,
                endsAt: offer.endsAt.toISOString(),
              }
            : null,
        };
      }),
    });
  }),
);
