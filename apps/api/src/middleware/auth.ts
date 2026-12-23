import type { NextFunction, Request, Response } from 'express';
import { createHash } from 'node:crypto';
import type { Role } from '@sahl/shared';
import { getPrisma } from '../db/prisma.js';
import { HttpError } from '../lib/http.js';

export const SESSION_COOKIE = 'sahl_session';

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const raw = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/**
 * Resolves the cookie to a live session. The database is the authority: a
 * revoked session, an expired one, a suspended account or a deleted user all
 * end here, no matter what the client still holds.
 */
export async function attachAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return next();
  const prisma = getPrisma();
  if (!prisma) return next();
  const session = await prisma.userSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) return next();
  if (session.user.status !== 'ACTIVE' || session.user.deletedAt) return next();
  /* A session made before the account's last password change or suspension is
     not the account's session any more (owner, 23 Dec 2026). */
  if (session.sessionVersion !== session.user.sessionVersion) return next();
  req.auth = {
    userId: session.userId,
    sessionId: session.id,
    /* A preview session answers every route as the role it previews. The desks
       the account really owns stay shut because no route is asked for them. */
    role: session.previewRole ?? session.user.role,
    previewRole: session.previewRole,
    /* An owner or driver preview is a look, not a session: a write there would
       be a real listing or ride published in the admin's own name (owner's
       limit, 21 Dec 2026). Student previews write normally. */
    previewReadOnly: session.previewRole !== null && session.previewRole !== 'STUDENT',
    emailVerified: session.user.emailVerifiedAt !== null,
    phoneVerified: session.user.phoneVerifiedAt !== null,
  };
  next();
}

/**
 * A read-only preview may look at everything the role sees and change nothing.
 * It sits after `attachAuth`, so it knows which session is asking.
 */
export function refusePreviewWrites(req: Request, _res: Response, next: NextFunction): void {
  const safe = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
  /* Leaving the preview is not a change to the platform: a read-only preview
     that could not end would trap the admin in it. */
  const leaving = req.path.startsWith('/admin/preview');
  if (safe || leaving || !req.auth?.previewReadOnly) return next();
  next(
    new HttpError(
      403,
      'FORBIDDEN',
      'This is a read-only preview. Go back to the admin desk to change anything.',
    ),
  );
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.'));
    return;
  }
  next();
}

/**
 * A student can also be a driver or a landlord, and the account stays a student
 * account so he keeps ordering food and booking rides. What opens the provider
 * side is the profile the desk approved, not a role change: this is where a
 * request asking for DRIVER or PROPERTY_OWNER accepts a student who holds one,
 * and gives the request the provider role for the rest of its life so every
 * check downstream reads the same thing.
 */
async function providerRoleFor(userId: string, wanted: Role): Promise<Role | null> {
  const prisma = getPrisma();
  if (!prisma) return null;
  if (wanted === 'DRIVER') {
    const profile = await prisma.driverProfile.findUnique({ where: { userId }, select: { id: true } });
    return profile ? 'DRIVER' : null;
  }
  if (wanted === 'PROPERTY_OWNER') {
    const profile = await prisma.propertyOwnerProfile.findUnique({ where: { userId }, select: { id: true } });
    return profile ? 'PROPERTY_OWNER' : null;
  }
  return null;
}

/**
 * The provider role this account actually holds, for routes that read the role
 * rather than gating on it. A student who was approved as a driver keeps his
 * student account, so his token still says STUDENT: the profile he holds is
 * what makes the verification screens his. Returns null when he holds none.
 */
export async function heldProviderRoles(userId: string): Promise<Role[]> {
  const held: Role[] = [];
  for (const wanted of ['DRIVER', 'PROPERTY_OWNER'] as const) {
    if (await providerRoleFor(userId, wanted)) held.push(wanted);
  }
  return held;
}

export async function effectiveProviderRole(userId: string, role: Role): Promise<Role | null> {
  if (role !== 'STUDENT') return role;
  const [first] = await heldProviderRoles(userId);
  return first ?? null;
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.'));
      return;
    }
    if (roles.includes(req.auth.role)) {
      next();
      return;
    }
    const wanted = roles.find((role) => role === 'DRIVER' || role === 'PROPERTY_OWNER');
    if (req.auth.role === 'STUDENT' && wanted) {
      void providerRoleFor(req.auth.userId, wanted)
        .then((effective) => {
          if (!effective) {
            next(new HttpError(403, 'FORBIDDEN', 'This account cannot open that area.'));
            return;
          }
          req.auth = { ...req.auth!, role: effective };
          next();
        })
        .catch(next);
      return;
    }
    next(new HttpError(403, 'FORBIDDEN', 'This account cannot open that area.'));
  };
}

/**
 * Actions that commit something to another person need a verified account.
 *
 * The email is the account's proof: a student who confirmed their address can
 * book, order and ask for a flat without waiting for anyone. The mobile is the
 * line a provider is reached on, so it stays required for the people who take
 * bookings (drivers, kitchen and property owners) and is confirmed by hand at
 * the admin desk, because there is no free SMS route in Egypt.
 */
/**
 * Nothing a provider offers reaches a student until the desk has approved them.
 *
 * A shop, a flat or a ride can only be published by someone whose profile photo
 * is on their account and whose verification request is APPROVED. Without this
 * the platform would carry listings from people nobody has looked at, which is
 * the one thing a marketplace cannot afford. The answer says which of the two is
 * missing, so the person is told what to do rather than "forbidden".
 */
export async function requireApprovedProvider(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.auth) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.');
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const user = await prisma.user.findUnique({
      where: { id: req.auth.userId },
      select: { avatarUrl: true, role: true },
    });
    if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.');
    /* The desk is not a provider and never becomes one: it looks at every
       listing, publishes on nobody's behalf and needs no documents of its own. */
    if (req.auth.role === 'ADMIN') {
      next();
      return;
    }
    if (!user.avatarUrl) {
      throw new HttpError(
        403,
        'PROFILE_PHOTO_MISSING',
        'Add a profile photo before you publish anything. It is how students recognise you.',
      );
    }
    /* A student who was approved as a driver keeps his student account, so the
       role on his row says STUDENT. The provider role he was let in with is the
       one his documents were sent under. */
    const providerRole = (await effectiveProviderRole(req.auth.userId, req.auth.role)) ?? user.role;
    const request = await prisma.verificationRequest.findFirst({
      where: { userId: req.auth.userId, role: providerRole },
      orderBy: { createdAt: 'desc' },
      select: { status: true, decisionReason: true },
    });
    if (!request) {
      throw new HttpError(
        403,
        'VERIFICATION_REQUIRED',
        'Send your verification documents before you publish anything.',
      );
    }
    if (request.status !== 'VERIFIED') {
      const because = request.decisionReason ? ` The desk said: ${request.decisionReason}` : '';
      throw new HttpError(
        403,
        'VERIFICATION_PENDING',
        request.status === 'REJECTED'
          ? `Your verification was rejected.${because}`
          : `Your verification is still with the desk.${because}`,
      );
    }
    next();
  } catch (error) {
    next(error);
  }
}

export function requireVerified(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.'));
    return;
  }
  /* The desk's own account passes every gate: whoever runs the platform has to
     be able to walk the whole flow the way a student does, from the first
     order to the last, without stopping at a wall built for other accounts. */
  if (req.auth.role === 'ADMIN') {
    next();
    return;
  }
  if (!req.auth.emailVerified) {
    next(new HttpError(403, 'FORBIDDEN', 'Confirm your email before doing this.'));
    return;
  }
  /* The mobile number is contact data: there is no mobile verification on the
     platform at all, so it can never hold a provider back. */
  next();
}
