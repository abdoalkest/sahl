import { Router, type Response } from 'express';
import { sensitiveLimit } from '../../lib/rate-limit.js';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { env } from '../../env.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { contactPhoneSchema, emailSchema, fullNameSchema, passwordSchema, phoneSchema } from '../../lib/identity.js';
import { requireAuth } from '../../middleware/auth.js';
import {
  beginEnrolment,
  completeChallenge,
  confirmEmailRecovery,
  disableMfa,
  finishEnrolment,
  mfaState,
  requestEmailRecovery,
} from './mfa.service.js';
import { forgetIdentity, readCookie, SESSION_COOKIE } from '../../middleware/auth.js';
import {
  changePassword,
  createSession,
  devCodeDelivery,
  login,
  me,
  register,
  requestPasswordReset,
  resendCode,
  resetPassword,
  revokeAllSessions,
  revokeOtherSessions,
  revokeSession,
  toSessionUser,
  verifyCode,
} from './auth.service.js';

export const authRouter = Router();

function clientMeta(req: { ip?: string; get(name: string): string | undefined }) {
  return { ipAddress: req.ip ?? null, userAgent: req.get('user-agent') ?? null };
}

function setSessionCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    // In production the web app and the API can sit on different hosts, so the
    // session cookie has to travel cross-site and only over HTTPS.
    sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
    secure: env.nodeEnv === 'production',
    path: '/',
    expires: expiresAt,
  });
}

/** The write token lives in a cookie JavaScript can read, on purpose: the page
 *  has to copy it into a header, and a cross-site page cannot read it. */
export const CSRF_COOKIE = 'sahl_csrf';

function setCsrfCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
    secure: env.nodeEnv === 'production',
    path: '/',
    expires: expiresAt,
  });
}

function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

function prismaOr503() {
  const prisma = getPrisma();
  if (!prisma) throw HttpError.databaseNotConfigured();
  return prisma;
}

const city = z.string().trim().max(80).optional();

const registerSchema = z.discriminatedUnion('role', [
  z.object({
    role: z.literal('STUDENT'),
    fullName: fullNameSchema,
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    locale: z.enum(['AR', 'EN']).default('AR'),
    city,
    university: z.string().trim().min(2).max(120),
    faculty: z.string().trim().min(2).max(120),
    academicYear: z.string().trim().min(1).max(40),
    studentNumber: z.string().trim().min(3).max(40),
  }),
  z.object({
    role: z.literal('DRIVER'),
    fullName: fullNameSchema,
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    locale: z.enum(['AR', 'EN']).default('AR'),
    city,
  }),
  z.object({
    role: z.literal('PROPERTY_OWNER'),
    fullName: fullNameSchema,
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    locale: z.enum(['AR', 'EN']).default('AR'),
    city,
  }),
  z.object({
    role: z.literal('RESTAURANT_OWNER'),
    fullName: fullNameSchema,
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    locale: z.enum(['AR', 'EN']).default('AR'),
    businessName: z.string().trim().min(2).max(120),
    businessType: z.enum(['RESTAURANT', 'CAFE', 'STORE', 'SERVICE_PROVIDER']),
    area: z.string().trim().min(2).max(80),
    addressLine: z.string().trim().min(5).max(200),
    businessPhone: contactPhoneSchema,
    description: z.string().trim().max(1000).optional(),
  }),
]);

authRouter.post(
  '/register',
  sensitiveLimit({ windowMs: 60 * 60_000, limit: 12, name: 'register' }),
  asyncHandler(async (req, res) => {
    const input = registerSchema.parse(req.body);
    const prisma = prismaOr503();
    const common = {
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      password: input.password,
      locale: input.locale,
      ...(input.role === 'RESTAURANT_OWNER' ? {} : { city: input.city }),
    };
    const payload =
      input.role === 'STUDENT'
        ? {
            ...common,
            role: 'STUDENT' as const,
            student: {
              university: input.university,
              faculty: input.faculty,
              academicYear: input.academicYear,
              studentNumber: input.studentNumber,
            },
          }
        : input.role === 'RESTAURANT_OWNER'
          ? {
              ...common,
              role: 'RESTAURANT_OWNER' as const,
              business: {
                name: input.businessName,
                businessType: input.businessType,
                area: input.area,
                addressLine: input.addressLine,
                phone: input.businessPhone,
                ...(input.description ? { description: input.description } : {}),
              },
            }
          : { ...common, role: input.role };

    const result = await register(prisma, payload, clientMeta(req));
    setSessionCookie(res, result.token, new Date(Date.now() + 30 * 86_400_000));
    setCsrfCookie(res, result.csrfToken, new Date(Date.now() + 30 * 86_400_000));
    sendData(
      res,
      {
        user: toSessionUser(result.user),
        ...(devCodeDelivery ? { devCodes: result.devCodes } : {}),
        delivered: result.delivered,
        csrfToken: result.csrfToken,
      },
      201,
    );
  }),
);

authRouter.post(
  '/login',
  sensitiveLimit({ windowMs: 15 * 60_000, limit: 20, name: 'login' }),
  asyncHandler(async (req, res) => {
    const body = z
      .object({ email: emailSchema, password: z.string().min(1).max(200) })
      .parse(req.body);
    const prisma = prismaOr503();
    const result = await login(prisma, body.email, body.password, clientMeta(req));
    if ('mfaRequired' in result) {
      /* No session and no cookie: the password bought a challenge, nothing else. */
      sendData(res, { mfaRequired: true, challengeId: result.challengeId, user: toSessionUser(result.user) });
      return;
    }
    setSessionCookie(res, result.token, new Date(Date.now() + 30 * 86_400_000));
    setCsrfCookie(res, result.csrfToken, new Date(Date.now() + 30 * 86_400_000));
    sendData(res, { user: toSessionUser(result.user), csrfToken: result.csrfToken });
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    if (req.auth) await revokeSession(prisma, req.auth.userId, req.auth.sessionId).catch(() => undefined);
    /* The read cache is dropped here too: without this the same server went on
       answering «signed in» to `/auth/me` for twenty seconds after the button
       was pressed (owner, 25 Dec 2026). */
    forgetIdentity(readCookie(req, SESSION_COOKIE));
    clearSessionCookie(res);
    res.clearCookie(CSRF_COOKIE, { path: '/' });
    sendData(res, { signedOut: true });
  }),
);

/**
 * Answers 200 either way. A signed-out visitor is a normal state, not an error,
 * and the client should not have to treat it as a failure to handle.
 */
authRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    /* Who the session belongs to is never a cached answer: the browser kept the
       signed-out body from before the sign-in and every public page went on
       saying «تسجيل الدخول» to a student who was signed in (owner, 25 Dec 2026). */
    res.setHeader('cache-control', 'no-store');
    if (!req.auth) {
      sendData(res, { signedIn: false });
      return;
    }
    const prisma = prismaOr503();
    const auth = req.auth;
    const data = await me(prisma, auth.userId, auth.sessionId);
    /* In a preview the client must read the role being previewed, and it must
       know a way back to the desk exists. */
    const session = await prisma.userSession.findUnique({
      where: { id: auth.sessionId },
      select: { previewRole: true, impersonatedUserId: true, impersonatedReason: true },
    });
    /* A student can hold a driver or a landlord profile without becoming one:
       the client needs to know which provider areas he may open. */
    const [driver, owner] = await Promise.all([
      prisma.driverProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } }),
      prisma.propertyOwnerProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } }),
    ]);
    const providerRoles = [...(driver ? ['DRIVER'] : []), ...(owner ? ['PROPERTY_OWNER'] : [])];
    sendData(res, {
      signedIn: true,
      ...data,
      user: { ...data.user, role: auth.role, providerRoles },
      preview: session?.previewRole ?? null,
      /* A support session says so, and says whose account it is, so the screen
         can carry a way out and the person is never left guessing (owner,
         25 Dec 2026). */
      impersonating: session?.impersonatedUserId ? { reason: session.impersonatedReason ?? null } : null,
    });
  }),
);

authRouter.post(
  '/verification/resend',
  requireAuth,
  sensitiveLimit({ windowMs: 15 * 60_000, limit: 5, name: 'code-resend' }),
  asyncHandler(async (req, res) => {
    const { purpose } = z
      .object({ purpose: z.enum(['EMAIL_VERIFICATION']) })
      .parse(req.body);
    const prisma = prismaOr503();
    const result = await resendCode(prisma, req.auth!.userId, purpose);
    /* `sent` says the code was issued; `delivered` says a message actually left
       the building. No mail or SMS provider is connected in this build, so the
       second one is false and the page tells the student to ask an admin. */
    sendData(res, {
      sent: true,
      delivered: result.delivered,
      ...(devCodeDelivery ? { devCode: result.code } : {}),
    });
  }),
);

authRouter.post(
  '/verification/confirm',
  requireAuth,
  sensitiveLimit({ windowMs: 15 * 60_000, limit: 15, name: 'code-confirm' }),
  asyncHandler(async (req, res) => {
    const { purpose, code } = z
      .object({
        purpose: z.enum(['EMAIL_VERIFICATION']),
        code: z.string().trim().regex(/^\d{6}$/, 'Enter the six digits.'),
      })
      .parse(req.body);
    const prisma = prismaOr503();
    const user = await verifyCode(prisma, req.auth!.userId, purpose, code);
    sendData(res, { user: toSessionUser(user) });
  }),
);

authRouter.post(
  '/password/forgot',
  sensitiveLimit({ windowMs: 60 * 60_000, limit: 5, name: 'password-forgot' }),
  asyncHandler(async (req, res) => {
    const { email } = z.object({ email: emailSchema }).parse(req.body);
    const prisma = prismaOr503();
    await requestPasswordReset(prisma, email);
    sendData(res, { received: true }, 202);
  }),
);

authRouter.post(
  '/password/reset',
  sensitiveLimit({ windowMs: 60 * 60_000, limit: 10, name: 'password-reset' }),
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        email: emailSchema,
        code: z.string().trim().regex(/^\d{6}$/, 'Enter the six digits.'),
        password: passwordSchema,
      })
      .parse(req.body);
    const prisma = prismaOr503();
    await resetPassword(prisma, body.email, body.code, body.password);
    clearSessionCookie(res);
    sendData(res, { reset: true });
  }),
);

authRouter.post(
  '/password/change',
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = z
      .object({ currentPassword: z.string().min(1).max(200), password: passwordSchema })
      .parse(req.body);
    const prisma = prismaOr503();
    await changePassword(prisma, req.auth!.userId, req.auth!.sessionId, body.currentPassword, body.password);
    sendData(res, { changed: true });
  }),
);

authRouter.get(
  '/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    const auth = req.auth!;
    const sessions = await prisma.userSession.findMany({
      where: { userId: auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    sendData(
      res,
      sessions.map((session) => ({
        id: session.id,
        createdAt: session.createdAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        ipAddress: session.ipAddress,
        userAgent: session.userAgent,
        current: session.id === auth.sessionId,
      })),
    );
  }),
);

authRouter.delete(
  '/sessions/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    const id = z.string().min(5).max(60).parse(req.params.id);
    await revokeSession(prisma, req.auth!.userId, id);
    if (id === req.auth!.sessionId) clearSessionCookie(res);
    sendData(res, { revoked: true });
  }),
);

authRouter.post(
  '/sessions/revoke-others',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    const count = await revokeOtherSessions(prisma, req.auth!.userId, req.auth!.sessionId);
    sendData(res, { revoked: count });
  }),
);

authRouter.post(
  '/sessions/revoke-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    await revokeAllSessions(prisma, req.auth!.userId);
    clearSessionCookie(res);
    sendData(res, { revoked: true });
  }),
);

/* ---- the desk's second factor -------------------------------------------
   Setup hands the seed back once so it can be drawn as a QR code and typed
   by hand if the camera refuses. Verify is what turns it on; until then the
   account is exactly as it was. */

authRouter.get(
  '/mfa',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    sendData(res, await mfaState(prisma, req.auth!.userId));
  }),
);

authRouter.post(
  '/mfa/setup',
  requireAuth,
  sensitiveLimit({ windowMs: 60_000, limit: 10, name: 'mfa-setup' }),
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId }, select: { email: true, fullName: true } });
    const account = user?.email ?? req.auth!.userId;
    sendData(res, await beginEnrolment(prisma, req.auth!.userId, account));
  }),
);

authRouter.post(
  '/mfa/verify',
  requireAuth,
  sensitiveLimit({ windowMs: 60_000, limit: 10, name: 'mfa-verify' }),
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    const { code } = z.object({ code: z.string().trim().min(6).max(6) }).parse(req.body);
    const result = await finishEnrolment(prisma, req.auth!.userId, code);
    sendData(res, result);
  }),
);

authRouter.post(
  '/mfa/disable',
  requireAuth,
  sensitiveLimit({ windowMs: 60_000, limit: 10, name: 'mfa-disable' }),
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    const { code } = z.object({ code: z.string().trim().min(6).max(20) }).parse(req.body);
    await disableMfa(prisma, req.auth!.userId, code);
    sendData(res, { enabled: false });
  }),
);

/* Losing the phone. A desk with somebody else in it is cleared by that person
   in a minute; a desk with nobody else waits a day on a code sent to the
   mailbox, and the request is announced the moment it is made. */

authRouter.post(
  '/mfa/recovery/request',
  requireAuth,
  sensitiveLimit({ windowMs: 3600_000, limit: 3, name: 'mfa-recovery-request' }),
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId }, select: { preferredLocale: true } });
    const locale = user?.preferredLocale === 'EN' ? 'EN' : 'AR';
    sendData(res, await requestEmailRecovery(prisma, req.auth!.userId, { ...clientMeta(req), locale }));
  }),
);

authRouter.post(
  '/mfa/recovery/confirm',
  requireAuth,
  sensitiveLimit({ windowMs: 600_000, limit: 10, name: 'mfa-recovery-confirm' }),
  asyncHandler(async (req, res) => {
    const prisma = prismaOr503();
    const { code } = z.object({ code: z.string().trim().min(6).max(12) }).parse(req.body);
    sendData(res, await confirmEmailRecovery(prisma, req.auth!.userId, code));
  }),
);

/* The second half of a desk sign-in: the challenge from /auth/login, answered
   with six digits or one recovery code. Only here does a session exist. */

authRouter.post(
  '/mfa/challenge',
  sensitiveLimit({ windowMs: 15 * 60_000, limit: 20, name: 'mfa-challenge' }),
  asyncHandler(async (req, res) => {
    const body = z.object({ challengeId: z.string().trim().min(5).max(60), code: z.string().trim().min(6).max(20) }).parse(req.body);
    const prisma = prismaOr503();
    const { userId } = await completeChallenge(prisma, body.challengeId, body.code);
    const session = await createSession(prisma, userId, clientMeta(req));
    await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    setSessionCookie(res, session.token, new Date(Date.now() + 30 * 86_400_000));
    setCsrfCookie(res, session.csrfToken, new Date(Date.now() + 30 * 86_400_000));
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    sendData(res, { user: toSessionUser(user), csrfToken: session.csrfToken });
  }),
);
