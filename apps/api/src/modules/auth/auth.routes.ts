import { Router, type Response } from 'express';
import { sensitiveLimit } from '../../lib/rate-limit.js';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { env } from '../../env.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { contactPhoneSchema, emailSchema, fullNameSchema, passwordSchema, phoneSchema } from '../../lib/identity.js';
import { requireAuth } from '../../middleware/auth.js';
import { SESSION_COOKIE } from '../../middleware/auth.js';
import {
  changePassword,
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
      select: { previewRole: true },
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
    });
  }),
);

authRouter.post(
  '/verification/resend',
  requireAuth,
  sensitiveLimit({ windowMs: 15 * 60_000, limit: 5, name: 'code-resend' }),
  asyncHandler(async (req, res) => {
    const { purpose } = z
      .object({ purpose: z.enum(['EMAIL_VERIFICATION', 'PHONE_VERIFICATION']) })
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
        purpose: z.enum(['EMAIL_VERIFICATION', 'PHONE_VERIFICATION']),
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
