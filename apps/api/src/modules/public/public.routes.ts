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
