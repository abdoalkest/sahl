import type { NextFunction, Request, Response } from 'express';
import { env } from '../env.js';
import { HttpError } from '../lib/http.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Session cookies are SameSite=Lax, and this adds the second lock: a request
 * that changes something must come from this site. Browsers always send Origin
 * on those requests, so a cross-site form post cannot ride a live session.
 */
export function sameOriginOnly(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.get('origin');
  const site = req.get('sec-fetch-site');
  if (site === 'cross-site') {
    next(new HttpError(403, 'FORBIDDEN', 'Cross-site requests are not permitted.'));
    return;
  }
  if (!origin) return next();
  /* The web app proxies /api/v1 to the API's own domain, so the request the API
     receives names the proxy's host, not the site the person is on. Behind a
     proxy the browser's host is in x-forwarded-host, and the proxy's own
     protocol in x-forwarded-proto; without them every real POST from the site
     was refused while curl kept working (deploy incident, 25 Dec 2026). */
  const forwardedHost = (req.get('x-forwarded-host') ?? '').split(',')[0]?.trim();
  const forwardedProto = (req.get('x-forwarded-proto') ?? '').split(',')[0]?.trim() || req.protocol;
  const allowed = new Set([
    ...env.corsOrigins,
    `${req.protocol}://${req.get('host') ?? ''}`,
    ...(forwardedHost ? [`${forwardedProto}://${forwardedHost}`, `https://${forwardedHost}`, `http://${forwardedHost}`] : []),
  ]);
  if (!allowed.has(origin)) {
    next(new HttpError(403, 'FORBIDDEN', 'Requests must come from this site.'));
    return;
  }
  next();
}
