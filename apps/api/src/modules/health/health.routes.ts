import { getPrisma } from '../../db/prisma.js';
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
 * The public liveness answer: whether the API is up, and nothing else.
 *
 * It used to name the service, its version, how long the process had been
 * running and whether the database answered — a free map of the deployment for
 * anyone who asked (review, 22 Dec 2026). A monitor only needs the status code,
 * and the details live on `/health/ready`, which is what the platform's own
 * check calls.
 */
healthRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    /* A health line that never looks at the database says "fine" while the
       database is gone. One cheap question, and the answer is in the body
       (review, 22 Dec 2026). */
    const prisma = getPrisma();
    if (!prisma) return res.status(200).json({ ok: true, database: 'not_configured' });
    const started = Date.now();
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ ok: true, database: 'connected', ms: Date.now() - started });
    } catch {
      res.status(503).json({ ok: false, database: 'disconnected' });
    }
  }),
);
