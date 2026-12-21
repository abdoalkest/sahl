import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getPrisma } from '../db/prisma.js';
import { HttpError } from '../lib/http.js';
import { readCookie } from './auth.js';
import { CSRF_COOKIE } from '../modules/auth/auth.routes.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * A write that arrives with no session yet: signing in, registering, asking for
 * a reset. There is nothing to protect with a token at that point, and the
 * origin check in `sameOriginOnly` still applies.
 */
/* These have to match the real paths. The old list named `/auth/forgot-password`
   and `/auth/reset-password`, and the routes are `/auth/password/forgot` and
   `/auth/password/reset` — so the list protected nothing there and read as if it
   did (review, 21 Dec 2026). */
const EXEMPT = [/^\/auth\/(login|register|password\/forgot|password\/reset)$/, /^\/public\/contact$/];

const same = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

function issue(res: Response): string {
  const token = randomBytes(32).toString('base64url');
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
  return token;
}

/**
 * The second lock on a write, next to the origin check.
 *
 * The token is handed out in a cookie the page can read, and the page has to
 * copy it into `X-CSRF-Token`. A cross-site page can make the browser send the
 * cookie, but it cannot read it, so it cannot fill in the header.
 *
 * When the request carries a session, the header must match the token stored on
 * that session — so a token lifted from one session is useless on another.
 */
export async function csrfProtection(req: Request, res: Response, next: NextFunction): Promise<void> {
  const cookie = readCookie(req, CSRF_COOKIE);

  if (SAFE_METHODS.has(req.method)) {
    if (!cookie) issue(res);
    next();
    return;
  }

  if (EXEMPT.some((pattern) => pattern.test(req.path))) {
    next();
    return;
  }

  /* With no session there is no ambient credential to ride, so the route's own
     guard answers — a missing sign-in must read as 401, not as a CSRF refusal. */
  if (!req.auth) {
    next();
    return;
  }

  const header = req.get('x-csrf-token')?.trim() ?? '';
  if (!header) {
    next(new HttpError(403, 'FORBIDDEN', 'This request is missing its CSRF token.'));
    return;
  }

  {
    const prisma = getPrisma();
    if (prisma) {
      const session = await prisma.userSession
        .findUnique({ where: { id: req.auth.sessionId }, select: { csrfToken: true } })
        .catch(() => null);
      if (session?.csrfToken) {
        if (!same(header, session.csrfToken)) {
          next(new HttpError(403, 'FORBIDDEN', 'The CSRF token does not belong to this session.'));
          return;
        }
        next();
        return;
      }
    }
  }

  if (!cookie || !same(header, cookie)) {
    next(new HttpError(403, 'FORBIDDEN', 'The CSRF token does not match.'));
    return;
  }
  next();
}
