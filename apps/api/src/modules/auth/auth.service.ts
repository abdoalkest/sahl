import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Prisma, type PrismaClient, type User } from '@prisma/client';
import type { AuthMe, AuthSession, Role, SessionUser } from '@sahl/shared';
import { env } from '../../env.js';
import { HttpError } from '../../lib/http.js';
import { beginChallenge } from './mfa.service.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { hashToken } from '../../middleware/auth.js';
import { logger } from '../../lib/logger.js';
import { normaliseEmail } from '../../lib/identity.js';
import { mailConfigured, sendCodeEmail } from '../../lib/mailer.js';

const SESSION_DAYS = 30;
/* One account gets five codes an hour; the platform's free mail plan is 300 a day. */
const CODE_HOUR_MS = 60 * 60 * 1000;
const CODE_HOUR_LIMIT = 5;
const CODE_MINUTES = 10;
const CODE_ATTEMPTS = 5;

/* The code comes back in the response only when the environment asks for it
   by name; a development build is not an invitation on its own. */
export const devCodeDelivery = env.allowCodeEcho;

export function toSessionUser(user: User): SessionUser {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    fullName: user.fullName,
    role: user.role,
    status: user.status,
    preferredLocale: user.preferredLocale,
    emailVerified: user.emailVerifiedAt !== null,
    phoneVerified: user.phoneVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    avatarUrl: user.avatarUrl ?? null,
  };
}

export type SessionMeta = { ipAddress: string | null; userAgent: string | null };

/**
 * The session token exists in the client's cookie only. What the database keeps
 * is its SHA-256, so a database read cannot be replayed as a live login, and
 * revoking a session is a single row update that takes effect on the next call.
 */
export async function createSession(
  prisma: PrismaClient,
  userId: string,
  meta: SessionMeta,
): Promise<{ token: string; csrfToken: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  /* A separate secret for writes. It travels in a readable cookie and in a
     header; a cross-site page can cause the cookie to be sent but cannot read
     it, so it cannot fill in the header. */
  const csrfToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  /* The generation the account is on right now. When it moves, this session
     stops being accepted even if its cookie is still valid (owner, 23 Dec 2026). */
  const account = await prisma.user.findUnique({ where: { id: userId }, select: { sessionVersion: true } });
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      csrfToken,
      expiresAt,
      sessionVersion: account?.sessionVersion ?? 0,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    },
  });
  return { token, csrfToken, expiresAt };
}

/**
 * A six-digit code is only six digits: a plain SHA-256 of it is a lookup table
 * away from being read back. The hash is an HMAC keyed by CODE_PEPPER, which
 * lives in the environment and never in the database, so a dump of the table
 * alone cannot recover a live code. Rotating the pepper is a two-key move: the
 * new one in CODE_PEPPER, the old one in CODE_PEPPER_PREVIOUS until the last
 * code issued under it has expired.
 */
function codeHashWith(pepper: string | null, code: string, userId: string, purpose: string): string {
  const material = `${code}:${userId}:${purpose}`;
  return pepper
    ? createHmac('sha256', pepper).update(material).digest('hex')
    : createHash('sha256').update(material).digest('hex');
}

function codeHash(code: string, userId: string, purpose: string): string {
  return codeHashWith(env.codePepper, code, userId, purpose);
}

function sameHash(left: string, right: string): boolean {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * How a stored hash answers to the code that was typed:
 *
 *  - `current`   the pepper in the environment now,
 *  - `previous`  the pepper being rotated out,
 *  - `legacy`    a bare SHA-256, from before the pepper existed.
 *
 * The legacy case is not decoration. A code issued by a build that had no
 * pepper is still in someone's inbox for ten minutes, and when the next build
 * starts hashing with the pepper every one of those codes reads as "wrong" —
 * which is exactly what happened to the first password reset attempted against
 * the deployed site. Accepting it once and re-hashing it under the current
 * pepper closes that window without keeping a weak hash in the table.
 */
function matchKind(stored: string, code: string, userId: string, purpose: string): 'current' | 'previous' | 'legacy' | null {
  if (sameHash(codeHash(code, userId, purpose), stored)) return 'current';
  if (env.codePepperPrevious && sameHash(codeHashWith(env.codePepperPrevious, code, userId, purpose), stored)) {
    return 'previous';
  }
  if (sameHash(codeHashWith(null, code, userId, purpose), stored)) return 'legacy';
  return null;
}

function codeMatches(stored: string, code: string, userId: string, purpose: string): boolean {
  return matchKind(stored, code, userId, purpose) !== null;
}

/**
 * Codes are six digits, hashed, single use, ten minutes, five attempts.
 *
 * Every code goes to the account's mailbox, whatever it is for: confirming the
 * address or choosing a new password. There is no mobile verification at all —
 * a text message costs money the project does not spend, and the owner wants
 * none of it — so the mobile is contact data and nothing more.
 */
async function issueCode(
  prisma: PrismaClient,
  user: User,
  purpose: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET',
): Promise<{ code: string; delivered: boolean }> {
  /* Five codes an hour for one account, across every purpose. The free mail
     plan is 300 messages a day for the whole platform, so a single account
     must not be able to empty it. */
  const recent = await prisma.verificationCode.count({
    where: { userId: user.id, createdAt: { gt: new Date(Date.now() - CODE_HOUR_MS) } },
  });
  if (recent >= CODE_HOUR_LIMIT) {
    throw new HttpError(429, 'RATE_LIMITED', 'You asked for too many codes. Try again in an hour.');
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const target = user.email;
  await prisma.$transaction([
    prisma.verificationCode.updateMany({
      where: { userId: user.id, purpose, consumedAt: null },
      data: { consumedAt: new Date() },
    }),
    prisma.verificationCode.create({
      data: {
        userId: user.id,
        purpose,
        target,
        codeHash: codeHash(code, user.id, purpose),
        expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
      },
    }),
  ]);
  if (devCodeDelivery) {
    logger.info('verification_code_issued', { userId: user.id, purpose, target, code });
    return { code, delivered: true };
  }
  if (mailConfigured) {
    const sent = await sendCodeEmail(user.email, code, purpose, user.preferredLocale);
    if (sent) return { code, delivered: true };
  }
  logger.warn('verification_code_not_delivered', {
    userId: user.id,
    purpose,
    reason: 'mail delivery failed or not configured',
  });
  return { code, delivered: false };
}

async function consumeCode(
  prisma: PrismaClient,
  user: User,
  purpose: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET',
  code: string,
): Promise<void> {
  /* Every row that has not been used yet, newest first. Issuing a code closes
     the ones before it, so normally there is one — but a code can also be
     issued by an older build, or by two requests that raced, and then the
     person typing the code they were sent must still get in. */
  const records = await prisma.verificationCode.findMany({
    where: { userId: user.id, purpose, consumedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });
  if (records.length === 0) throw new HttpError(422, 'VALIDATION_ERROR', 'Ask for a new code first.');

  const now = Date.now();
  let matched: { record: (typeof records)[number]; kind: 'current' | 'previous' | 'legacy' } | null = null;
  let newestLive: (typeof records)[number] | null = null;

  for (const record of records) {
    if (record.expiresAt.getTime() <= now) continue;
    if (record.attempts >= CODE_ATTEMPTS) continue;
    newestLive ??= record;
    const kind = matchKind(record.codeHash, code.trim(), user.id, purpose);
    if (kind) {
      matched = { record, kind };
      break;
    }
  }

  if (!matched) {
    const newest = newestLive ?? records[0];
    if (!newest) throw new HttpError(422, 'VALIDATION_ERROR', 'Ask for a new code first.');
    if (newest.expiresAt.getTime() <= now) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That code has expired. Ask for a new one.');
    }
    if (newest.attempts >= CODE_ATTEMPTS) {
      throw new HttpError(429, 'RATE_LIMITED', 'Too many wrong attempts. Ask for a new code.');
    }
    await prisma.verificationCode.update({ where: { id: newest.id }, data: { attempts: { increment: 1 } } });
    throw new HttpError(422, 'VALIDATION_ERROR', 'That code is not right.');
  }

  /* One code, one use, even when two requests arrive together: the row is
     claimed by a conditional update, and only the request that claimed it
     carries on. The loser is told the code is not valid any more. */
  const claimed = await prisma.verificationCode.updateMany({
    where: { id: matched.record.id, consumedAt: null },
    data: {
      consumedAt: new Date(),
      /* A code that was stored under the old rule is stored under the new one
         on the way out, so the weak hash does not outlive its use. */
      ...(matched.kind === 'legacy' && env.codePepper
        ? { codeHash: codeHash(code.trim(), user.id, purpose) }
        : {}),
    },
  });
  if (claimed.count !== 1) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'That code has already been used. Ask for a new one.');
  }
}

function slugify(value: string): string {
  const latin = value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return latin.length >= 3 ? latin : 'business';
}

export type RegisterInput = {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  locale: 'AR' | 'EN';
  role: Exclude<Role, 'ADMIN'>;
  city?: string;
  student?: { university: string; faculty: string; academicYear: string; studentNumber: string };
  business?: {
    name: string;
    businessType: 'RESTAURANT' | 'CAFE' | 'STORE' | 'SERVICE_PROVIDER';
    area: string;
    addressLine: string;
    phone: string;
    description?: string;
  };
};

export async function register(
  prisma: PrismaClient,
  input: RegisterInput,
  meta: SessionMeta,
): Promise<{
  user: User;
  token: string;
  csrfToken: string;
  devCodes: { email: string };
  delivered: { email: boolean };
}> {
  const passwordHash = await hashPassword(input.password);
  let user: User;
  try {
    user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: input.email,
          phone: input.phone,
          passwordHash,
          fullName: input.fullName,
          role: input.role,
          preferredLocale: input.locale,
          ...(input.role === 'STUDENT' && input.student
            ? {
                studentProfile: {
                  create: {
                    university: input.student.university,
                    faculty: input.student.faculty,
                    academicYear: input.student.academicYear,
                    studentNumber: input.student.studentNumber,
                    city: input.city ?? null,
                  },
                },
              }
            : {}),
          ...(input.role === 'DRIVER'
            ? { driverProfile: { create: { city: input.city ?? null } } }
            : {}),
          ...(input.role === 'PROPERTY_OWNER'
            ? { propertyOwnerProfile: { create: { city: input.city ?? null } } }
            : {}),
        },
      });
      if (input.role === 'RESTAURANT_OWNER' && input.business) {
        const suffix = randomBytes(3).toString('hex');
        await tx.restaurant.create({
          data: {
            ownerId: created.id,
            name: input.business.name,
            slug: `${slugify(input.business.name)}-${suffix}`,
            businessType: input.business.businessType,
            description: input.business.description ?? null,
            addressLine: input.business.addressLine,
            area: input.business.area,
            phone: input.business.phone,
            verificationStatus: 'NOT_SUBMITTED',
            isActive: false,
          },
        });
      }
      return created;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const field = String((error.meta?.target as string[] | undefined)?.[0] ?? 'email');
      throw new HttpError(
        409,
        'CONFLICT',
        field === 'phone'
          ? 'This mobile number already has an account.'
          : 'This email already has an account.',
        { field },
      );
    }
    throw error;
  }

  const emailCode = await issueCode(prisma, user, 'EMAIL_VERIFICATION');
  const { token, csrfToken } = await createSession(prisma, user.id, meta);
  return {
    user,
    token,
    csrfToken,
    devCodes: { email: emailCode.code },
    delivered: { email: emailCode.delivered },
  };
}

/**
 * A guard against password guessing on one account.
 *
 * It used to be a Map in the process: on a serverless deployment each instance
 * kept its own count, so the limit was "ten failures per instance" and an
 * attacker who spread the attempts over instances never met it. It also grew
 * without bound. The count lives in the same table as the rate limiter now, so
 * every instance sees the same number, and each failure is written down.
 */
const FAILURE_WINDOW_MINUTES = 15;
const FAILURE_LIMIT = 10;

function failureKey(email: string): string {
  return `login:${email.toLowerCase()}`;
}

async function recentFailures(prisma: PrismaClient, key: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*)::bigint AS count FROM rate_limit_hits
    WHERE key = ${key} AND hit_at > now() - make_interval(mins => ${FAILURE_WINDOW_MINUTES}::int)
  `;
  return Number(rows[0]?.count ?? 0);
}

async function noteFailure(prisma: PrismaClient, key: string): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO rate_limit_hits (key, hit_at) VALUES (${key}, now())
  `;
  /* The rows outside the window are of no use to anybody; clearing them here
     keeps the table from growing with every typo ever made. The sweep is for
     every key, not just this one: a key that is never tried again would
     otherwise keep its rows for ever (review, 22 Dec 2026). */
  await prisma.$executeRaw`
    DELETE FROM rate_limit_hits
    WHERE hit_at <= now() - make_interval(mins => ${FAILURE_WINDOW_MINUTES}::int)
  `;
}

async function clearFailures(prisma: PrismaClient, key: string): Promise<void> {
  await prisma.$executeRaw`DELETE FROM rate_limit_hits WHERE key = ${key}`;
}

export type LoginResult =
  | { user: User; token: string; csrfToken: string }
  /** The password was right; the desk account still owes its code. */
  | { user: User; mfaRequired: true; challengeId: string };

export async function login(
  prisma: PrismaClient,
  email: string,
  password: string,
  meta: SessionMeta,
): Promise<LoginResult> {
  const key = failureKey(email);
  if ((await recentFailures(prisma, key)) >= FAILURE_LIMIT) {
    throw new HttpError(429, 'RATE_LIMITED', 'Too many attempts. Try again in a few minutes.');
  }
  const user = await prisma.user.findUnique({ where: { email } });
  const matches = user ? await verifyPassword(password, user.passwordHash) : false;
  if (!user || !matches) {
    await noteFailure(prisma, key);
    /* Written down, not just counted: a run of these on one account is the
       signal that somebody is guessing, and it should outlive the process. */
    /* The address is written as a hash and the log says nothing about whether the
       account exists: a log reader should see that somebody is guessing, not a
       list of which addresses are registered. */
    logger.warn('login_failed', {
      emailHash: createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 16),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new HttpError(401, 'UNAUTHORIZED', 'Email or password is not correct.');
  }
  if (user.deletedAt || user.status !== 'ACTIVE') {
    throw new HttpError(403, 'FORBIDDEN', 'This account is not active. Contact support.');
  }
  await clearFailures(prisma, key);
  /* The desk carries a second factor, so its password is only the first half:
     no session, no cookie, just a challenge waiting for the code. */
  if (user.mfaEnabledAt) {
    const challengeId = await beginChallenge(prisma, user.id, meta);
    return { user, mfaRequired: true, challengeId };
  }
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const { token, csrfToken } = await createSession(prisma, user.id, meta);
  return { user, token, csrfToken };
}

export async function me(prisma: PrismaClient, userId: string, currentSessionId: string): Promise<AuthMe> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      studentProfile: true,
      driverProfile: true,
      propertyOwnerProfile: true,
      restaurants: { select: { id: true, name: true, verificationStatus: true }, take: 1 },
      verificationRequests: { orderBy: { submittedAt: 'desc' }, take: 1 },
      sessions: {
        where: { revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
        take: 5,
      },
    },
  });
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.');

  const profile: Record<string, string | null> | null =
    user.role === 'STUDENT'
      ? {
          university: user.studentProfile?.university ?? null,
          faculty: user.studentProfile?.faculty ?? null,
          academicYear: user.studentProfile?.academicYear ?? null,
          studentNumber: user.studentProfile?.studentNumber ?? null,
          city: user.studentProfile?.city ?? null,
        }
      : user.role === 'DRIVER'
        ? { city: user.driverProfile?.city ?? null }
        : user.role === 'PROPERTY_OWNER'
          ? { city: user.propertyOwnerProfile?.city ?? null }
          : null;

  const request = user.verificationRequests[0] ?? null;
  return {
    user: toSessionUser(user),
    profile,
    business: user.restaurants[0] ?? null,
    verification: request
      ? {
          role: request.role,
          status: request.status,
          submittedAt: request.submittedAt.toISOString(),
          decisionReason: request.decisionReason,
        }
      : null,
    sessions: user.sessions.map((session) => ({
      id: session.id,
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      current: session.id === currentSessionId,
    })),
  };
}

export async function revokeSession(prisma: PrismaClient, userId: string, sessionId: string): Promise<void> {
  const result = await prisma.userSession.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (result.count === 0) throw new HttpError(404, 'NOT_FOUND', 'That session is not active.');
}

export async function revokeOtherSessions(
  prisma: PrismaClient,
  userId: string,
  keepSessionId: string,
): Promise<number> {
  const result = await prisma.userSession.updateMany({
    where: { userId, revokedAt: null, id: { not: keepSessionId } },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

export async function revokeAllSessions(prisma: PrismaClient, userId: string): Promise<void> {
  await prisma.userSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function resendCode(
  prisma: PrismaClient,
  userId: string,
  purpose: 'EMAIL_VERIFICATION',
): Promise<{ code: string; delivered: boolean }> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.');
  if (purpose === 'EMAIL_VERIFICATION' && user.emailVerifiedAt) {
    throw new HttpError(409, 'CONFLICT', 'Your email is already confirmed.');
  }
  return issueCode(prisma, user, purpose);
}

/** An admin issuing a code to pass on by hand, when no provider is connected. */
export async function issueCodeForAdmin(
  prisma: PrismaClient,
  userId: string,
  purpose: 'EMAIL_VERIFICATION',
): Promise<{ code: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new HttpError(404, 'NOT_FOUND', 'That account does not exist.');
  const issued = await issueCode(prisma, user, purpose);
  return { code: issued.code };
}

export async function verifyCode(
  prisma: PrismaClient,
  userId: string,
  purpose: 'EMAIL_VERIFICATION',
  code: string,
): Promise<User> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.');
  await consumeCode(prisma, user, purpose, code);
  return prisma.user.update({
    where: { id: user.id },
    data: { emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
  });
}

export async function requestPasswordReset(prisma: PrismaClient, rawEmail: string): Promise<void> {
  /* The route normalises too; doing it here as well means a caller that forgets
     cannot make "A@B.com " and "a@b.com" two different people. */
  const user = await prisma.user.findUnique({ where: { email: normaliseEmail(rawEmail) } });
  // The answer is the same whether or not the address exists.
  if (!user || user.deletedAt) return;
  await issueCode(prisma, user, 'PASSWORD_RESET');
}

export async function resetPassword(
  prisma: PrismaClient,
  rawEmail: string,
  code: string,
  newPassword: string,
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: normaliseEmail(rawEmail) } });
  if (!user) throw new HttpError(422, 'VALIDATION_ERROR', 'That code is not right.');
  await consumeCode(prisma, user, 'PASSWORD_RESET', code);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(newPassword), sessionVersion: { increment: 1 } },
  });
  // A reset ends every existing session: whoever had the old password is out.
  await revokeAllSessions(prisma, user.id);
}

export async function changePassword(
  prisma: PrismaClient,
  userId: string,
  currentSessionId: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.');
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Your current password is not right.');
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(newPassword), sessionVersion: { increment: 1 } },
  });
  await prisma.userSession.updateMany({
    where: { userId, revokedAt: null, id: { not: currentSessionId } },
    data: { revokedAt: new Date() },
  });
}

export function toAuthSession(session: {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}): AuthSession {
  return {
    id: session.id,
    createdAt: session.createdAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    ipAddress: session.ipAddress,
    userAgent: session.userAgent,
    current: false,
  };
}
