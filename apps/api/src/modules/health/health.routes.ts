import { Router } from 'express';
import type { HealthReport, LivenessReport } from '@sahl/shared';
import { pingDatabase } from '../../db/prisma.js';
import { asyncHandler, sendData } from '../../lib/http.js';
import { env } from '../../env.js';

const startedAt = Date.now();

export const healthRouter: Router = Router();

function report(database: HealthReport['database']): HealthReport {
  return {
    status: database === 'connected' ? 'ok' : 'degraded',
    service: 'sahl-api',
    version: env.version,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    database,
    time: new Date().toISOString(),
  };
}

/**
 * Liveness: the process answered. Nothing else is checked, so a database
 * outage never makes a healthy instance look dead and get restarted.
 */
healthRouter.get('/health/live', (_req, res) => {
  const live: LivenessReport = {
    status: 'ok',
    service: 'sahl-api',
    version: env.version,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    time: new Date().toISOString(),
  };
  sendData(res, live);
});

/**
 * Readiness: can this instance serve traffic? The database has to answer.
 * A caller that gets anything but 200 should stop sending traffic here.
 */
healthRouter.get(
  '/health/ready',
  asyncHandler(async (_req, res) => {
    const database = await pingDatabase();
    sendData(res, report(database), database === 'connected' ? 200 : 503);
  }),
);

/**
 * The original single endpoint, kept for anything already pointed at it.
 * It answers 200 with the truth in `database`, so an old monitor that only
 * looks at the status code keeps working.
 */
healthRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    sendData(res, report(await pingDatabase()));
  }),
);
