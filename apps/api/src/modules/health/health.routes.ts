import { Router } from 'express';
import type { HealthReport } from '@sahl/shared';
import { pingDatabase } from '../../db/prisma.js';
import { asyncHandler, sendData } from '../../lib/http.js';
import { env } from '../../env.js';

const startedAt = Date.now();

export const healthRouter: Router = Router();

/**
 * Liveness and readiness in one answer. `database` reports the truth: connected,
 * unavailable, or not_configured when this environment has no DATABASE_URL yet.
 */
healthRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    const database = await pingDatabase();
    const report: HealthReport = {
      status: database === 'connected' ? 'ok' : 'degraded',
      service: 'sahl-api',
      version: env.version,
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      database,
      time: new Date().toISOString(),
    };
    sendData(res, report);
  }),
);
