import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { Router } from 'express';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole, SESSION_COOKIE, hashToken, readCookie } from '../../middleware/auth.js';
import { CSRF_COOKIE } from '../auth/auth.routes.js';
import { notifyUser } from '../../lib/notify.js';

/**
 * The admin's look at the platform as a student.
 *
 * It is a real session, not a link: the same account gets a second session whose
 * role is STUDENT, the browser is handed that session, and the admin's own
 * session is parked in a cookie so it can be handed back on the way out. Every
 * admin route answers 403 while the preview is on, because the request arrives
 * as a student, so no administrative write can happen by accident.
 *
 * Both the start and the end are written to the audit log with the admin as the
 * actor, so a preview is never invisible.
 */

const RETURN_COOKIE = 'sahl_preview_return';
const PREVIEW_HOURS = 2;

/* What an admin may look at, and what that look is allowed to do. A student
   preview is a real student session: the admin can take the journey end to end,
   which is the point of it. An owner or a driver preview is **read only** — a
   write there would land as a real listing or a real ride published in the
   admin's own name, which is exactly what the owner's limit forbids. */
const PREVIEW_ROLES = ['STUDENT', 'PROPERTY_OWNER', 'DRIVER', 'RESTAURANT_OWNER'] as const;
type PreviewRole = (typeof PREVIEW_ROLES)[number];
const READ_ONLY: ReadonlySet<PreviewRole> = new Set(['PROPERTY_OWNER', 'DRIVER', 'RESTAURANT_OWNER']);

export const previewRouter = Router();

function cookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: (process.env.NODE_ENV === 'production' ? 'none' : 'lax') as 'none' | 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  };
}

previewRouter.post(
  '/preview/start',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const current = readCookie(req, SESSION_COOKIE);
    if (!current) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.');

    const wanted = typeof req.body?.role === 'string' ? (req.body.role as PreviewRole) : 'STUDENT';
    if (!PREVIEW_ROLES.includes(wanted)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That is not a role to preview.', { field: 'role' });
    }

    const expiresAt = new Date(Date.now() + PREVIEW_HOURS * 60 * 60 * 1000);
    const token = randomBytes(32).toString('base64url');
    /* The preview is a session of its own, so it carries its own CSRF token:
       without one, every write during a preview fell back to the weaker
       cookie-only check (review, 20 Dec 2026 — HIGH-SEC-12). */
    const csrfToken = randomBytes(32).toString('base64url');
    const session = await prisma.userSession.create({
      data: {
        userId: req.auth!.userId,
        tokenHash: hashToken(token),
        csrfToken,
        previewRole: wanted,
        ipAddress: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
        expiresAt,
      },
      select: { id: true },
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: 'PREVIEW_STARTED',
        entityType: 'UserSession',
        entityId: session.id,
        after: { previewRole: wanted, readOnly: READ_ONLY.has(wanted) },
        ipAddress: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
      },
    });

    res.cookie(RETURN_COOKIE, current, cookieOptions(expiresAt));
    res.cookie(SESSION_COOKIE, token, cookieOptions(expiresAt));
    res.cookie(CSRF_COOKIE, csrfToken, { ...cookieOptions(expiresAt), httpOnly: false });
    sendData(res, { preview: true, role: wanted, readOnly: READ_ONLY.has(wanted), csrfToken });
  }),
);

/**
 * Entering one person's account to answer their question.
 *
 * This is the narrowest version of "the admin can see any account": a session of
 * its own (the admin's own session is parked and handed back on the way out), a
 * reason that is written down, a line in the audit log with who and when, and a
 * notice to the person whose account it is. The session cannot spend, refund,
 * delete or change how the account signs in, and no password is ever read or
 * stored (owner, 25 Dec 2026).
 */
previewRouter.post(
  '/impersonate',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const adminCookie = readCookie(req, SESSION_COOKIE);
    if (!adminCookie) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.');

    const parsed = z
      .object({ userId: z.string().trim().min(1).max(64), reason: z.string().trim().min(10).max(300) })
      .safeParse(req.body);
    if (!parsed.success) throw HttpError.validation(parsed.error.issues);

    const target = await prisma.user.findUnique({
      where: { id: parsed.data.userId },
      select: { id: true, fullName: true, role: true, status: true, deletedAt: true },
    });
    if (!target || target.deletedAt) throw HttpError.notFound('That account does not exist.');
    if (target.status !== 'ACTIVE') throw new HttpError(409, 'CONFLICT', 'That account is not active.');
    if (target.role === 'ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'An admin account is not entered this way.');
    }
    if (target.id === req.auth!.userId) {
      throw new HttpError(409, 'CONFLICT', 'That is your own account.');
    }

    const expiresAt = new Date(Date.now() + PREVIEW_HOURS * 60 * 60 * 1000);
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const session = await prisma.userSession.create({
      data: {
        userId: target.id,
        tokenHash: hashToken(token),
        csrfToken,
        /* The role is the account's own, so every desk and every screen behaves
           exactly as that person sees it. */
        previewRole: target.role,
        impersonatedUserId: target.id,
        impersonatedById: req.auth!.userId,
        impersonatedReason: parsed.data.reason,
        ipAddress: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
        expiresAt,
      },
      select: { id: true },
    });

    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: 'IMPERSONATION_STARTED',
        entityType: 'UserSession',
        entityId: session.id,
        after: { userId: target.id, reason: parsed.data.reason, readOnly: true },
        ipAddress: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
      },
    });

    /* The person whose account it is hears about it, with the reason. */
    await notifyUser(
      prisma as never,
      target.id,
      'ACCOUNT',
      ['فريق الدعم فتح حسابك', `فريق الدعم دخل حسابك للمساعدة: ${parsed.data.reason}. لو مش متوقع ده، كلّمنا فورًا.`],
      ['Support opened your account', `A member of the support team opened your account to help: ${parsed.data.reason}. If you did not expect it, tell us straight away.`],
      { sessionId: session.id, readOnly: 'true' },
    );

    res.cookie(RETURN_COOKIE, adminCookie, cookieOptions(expiresAt));
    res.cookie(SESSION_COOKIE, token, cookieOptions(expiresAt));
    res.cookie(CSRF_COOKIE, csrfToken, { ...cookieOptions(expiresAt), httpOnly: false });
    sendData(res, { impersonating: true, userId: target.id, name: target.fullName, role: target.role, csrfToken });
  }),
);

previewRouter.post(
  '/preview/end',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const parked = readCookie(req, RETURN_COOKIE);
    if (!parked) throw new HttpError(409, 'CONFLICT', 'There is no preview to leave.');

    const original = await prisma.userSession.findUnique({
      where: { tokenHash: hashToken(parked) },
      select: { id: true, userId: true, revokedAt: true, expiresAt: true, previewRole: true, csrfToken: true },
    });
    /* A support session acts as someone else, so the account on the session is
       not the admin's: the id that has to match is the one recorded when the
       session was opened (owner, 25 Dec 2026). */
    const current = await prisma.userSession.findUnique({
      where: { id: req.auth!.sessionId },
      select: { impersonatedById: true },
    });
    const actingAdminId = current?.impersonatedById ?? req.auth!.userId;
    if (!original || original.revokedAt || original.expiresAt.getTime() <= Date.now() || original.userId !== actingAdminId) {
      throw new HttpError(409, 'CONFLICT', 'The admin session behind this preview has ended. Sign in again.');
    }

    /* The preview session is the one being used right now: retire it. */
    await prisma.userSession.updateMany({
      where: { id: req.auth!.sessionId, previewRole: { not: null } },
      data: { revokedAt: new Date() },
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: 'PREVIEW_ENDED',
        entityType: 'UserSession',
        entityId: req.auth!.sessionId,
        ipAddress: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
      },
    });

    res.cookie(SESSION_COOKIE, parked, cookieOptions(original.expiresAt));
    /* Hand the admin's own CSRF token back with their session, so the next
       write after leaving the preview passes the session-bound check. */
    if (original.csrfToken) {
      res.cookie(CSRF_COOKIE, original.csrfToken, { ...cookieOptions(original.expiresAt), httpOnly: false });
    }
    res.clearCookie(RETURN_COOKIE, { path: '/' });
    sendData(res, { preview: false, role: 'ADMIN' });
  }),
);
