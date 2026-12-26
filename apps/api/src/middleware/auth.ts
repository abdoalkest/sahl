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
/**
 * Who a session belongs to, remembered for a moment.
 *
 * Every authenticated request paid two database round trips before it reached
 * its own query, and a page makes six or seven of them: the dashboard waited
 * six seconds for numbers the database answers in one. A read may use the
 * remembered answer for twenty seconds; a write always asks the database, so a
 * revoked session cannot write with a stale identity (owner, 25 Dec 2026).
 */
type CachedIdentity = {
  at: number;
  sessionId: string;
  userId: string;
  role: string;
  previewRole: string | null;
  impersonatedUserId: string | null;
  impersonatedById: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  sessionVersion: number;
  userVersion: number;
  active: boolean;
};
const IDENTITY_TTL_MS = 20_000;
const identities = new Map<string, CachedIdentity>();

/**
 * Forget a session's remembered identity.
 *
 * Signing out revoked the session and cleared the cookie, and `/auth/me` on the
 * same server still answered «signed in» for up to twenty seconds from the
 * read cache. A sign-out that leaves the session usable is not a sign-out
 * (owner, 25 Dec 2026).
 */
export function forgetIdentity(token: string | null | undefined): void {
  if (!token) return;
  identities.delete(hashToken(token));
}

export async function attachAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return next();
  const prisma = getPrisma();
  if (!prisma) return next();
  const key = hashToken(token);
  const readable = req.method === 'GET' || req.method === 'HEAD';
  const remembered = readable ? identities.get(key) : undefined;
  if (remembered && Date.now() - remembered.at < IDENTITY_TTL_MS) {
    if (!remembered.active) return next();
    req.auth = {
      userId: remembered.userId,
      sessionId: remembered.sessionId,
      role: remembered.role as never,
      previewRole: remembered.previewRole as never,
      previewReadOnly: remembered.previewRole !== null && remembered.previewRole !== 'STUDENT',
      impersonating: remembered.impersonatedUserId !== null,
      impersonatedUserId: remembered.impersonatedUserId,
      impersonatedById: remembered.impersonatedById,
      emailVerified: remembered.emailVerified,
      phoneVerified: remembered.phoneVerified,
    };
    return next();
  }
  const session = await prisma.userSession.findUnique({
    where: { tokenHash: key },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    identities.delete(key);
    return next();
  }
  if (session.user.status !== 'ACTIVE' || session.user.deletedAt) {
    identities.delete(key);
    return next();
  }
  /* A session made before the account's last password change or suspension is
     not the account's session any more (owner, 23 Dec 2026). */
  if (session.sessionVersion !== session.user.sessionVersion) return next();
  if (readable) {
    identities.set(key, {
      at: Date.now(),
      sessionId: session.id,
      userId: session.userId,
      role: session.previewRole ?? session.user.role,
      previewRole: session.previewRole ?? null,
      impersonatedUserId: session.impersonatedUserId ?? null,
      impersonatedById: session.impersonatedById ?? null,
      emailVerified: session.user.emailVerifiedAt !== null,
      phoneVerified: session.user.phoneVerifiedAt !== null,
      sessionVersion: session.sessionVersion,
      userVersion: session.user.sessionVersion,
      active: true,
    });
    if (identities.size > 5000) identities.clear();
  }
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
    /* A support session that acts as another person: the account it belongs to,
       who opened it, and why. Every money, delete and credential route refuses
       it, and the person is told (owner, 25 Dec 2026). */
    impersonating: session.impersonatedUserId !== null && session.impersonatedUserId !== undefined,
    impersonatedUserId: session.impersonatedUserId ?? null,
    impersonatedById: session.impersonatedById ?? null,
    emailVerified: session.user.emailVerifiedAt !== null,
    phoneVerified: session.user.phoneVerifiedAt !== null,
  };
  next();
}

/**
 * What a support session may not do, whatever the role it carries.
 *
 * The owner drew the line: no money out, no deletion, no change to the way a
 * person signs in. A support session is for seeing what the person sees and
 * answering their question, not for acting on their account (owner, 25 Dec
 * 2026).
 */
const IMPERSONATION_BLOCKED: Array<{ method: RegExp; path: RegExp }> = [
  { method: /^(POST|PATCH|PUT|DELETE)$/, path: /\/refunds?(\/|$)/ },
  { method: /^(POST|PATCH|PUT|DELETE)$/, path: /\/payouts?(\/|$)/ },
  { method: /^(POST|PATCH|PUT|DELETE)$/, path: /\/(password|change-password|reset-password|set-password)(\/|$)/ },
  { method: /^(POST|PATCH|PUT|DELETE)$/, path: /\/me\/(email|phone)(\/|$)/ },
  { method: /^(POST|PATCH|PUT|DELETE)$/, path: /\/(mfa|2fa|second-factor)(\/|$)/ },
  { method: /^(POST|PATCH|PUT|DELETE)$/, path: /\/auth\/(logout-all|sessions)(\/|$)/ },
  { method: /^DELETE$/, path: /.*/ },
];

export function refuseWhenImpersonating(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth?.impersonating) return next();
  const blocked = IMPERSONATION_BLOCKED.some((rule) => rule.method.test(req.method) && rule.path.test(req.path));
  if (!blocked) return next();
  next(
    new HttpError(
      403,
      'FORBIDDEN',
      'A support session cannot spend, refund, delete or change how this account signs in.',
      { impersonating: true },
    ),
  );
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
  /* A student verifies too: the student card is a paper like the licence, and
     opening a verification request was refused for the one role that had none
     to open (owner, 25 Dec 2026). A student who also holds a provider side
     verifies as that side, which is where his papers already are. */
  return first ?? 'STUDENT';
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
