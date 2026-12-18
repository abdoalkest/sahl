import { Router } from 'express';
import { SERVICE_CATALOGUE } from '@sahl/shared';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';
import { loadPublicHome } from './public.service.js';

export const publicRouter: Router = Router();

/** The service catalogue is static configuration, so it needs no database. */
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
import rateLimit from 'express-rate-limit';
import { catalogSchema, serviceSchema, loadCatalog } from './catalog.js';

publicRouter.get('/catalog/:service{/:id}', asyncHandler(async (req, res) => {
  const service = serviceSchema.safeParse(req.params.service);
  if (!service.success) throw HttpError.notFound();
  const id = z.string().regex(/^[a-z0-9]{8,30}$/i).optional().parse(req.params.id);
  const filters = catalogSchema.parse(req.query);
  const prisma = getPrisma();
  if (!prisma) throw HttpError.databaseNotConfigured();
  let result;
  try { result = await loadCatalog(prisma, service.data, filters, id); }
  catch { throw HttpError.databaseUnavailable(); }
  if (id && !result.items[0]) throw HttpError.notFound();
  res.setHeader('Cache-Control','no-store');
  sendData(res, id ? result.items[0] : result);
}));

const contactSchema = z.object({fullName:z.string().trim().min(2).max(100),email:z.email().max(254),topic:z.enum(['GENERAL','SUPPORT','PARTNERSHIP','PRIVACY']),message:z.string().trim().min(10).max(2000),website:z.literal('').optional()}).strict();
publicRouter.post('/contact', rateLimit({windowMs:60*60*1000,limit:3,standardHeaders:'draft-7',legacyHeaders:false}), asyncHandler(async (req,res) => {
  if (req.get('sec-fetch-site') === 'cross-site') throw new HttpError(403,'FORBIDDEN','Cross-site requests are not permitted.');
  if (!req.is('application/json')) throw HttpError.validation(null);
  const {website: _website,...data}=contactSchema.parse(req.body);
  const prisma=getPrisma();
  if(!prisma) throw HttpError.databaseNotConfigured();
  try { await prisma.contactMessage.create({data,select:{id:true}}); }
  catch { throw HttpError.databaseUnavailable(); }
  sendData(res,{received:true},201);
}));
