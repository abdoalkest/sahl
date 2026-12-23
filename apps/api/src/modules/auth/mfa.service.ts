import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { HttpError } from '../../lib/http.js';
import { open, seal } from '../../lib/seal.js';
import { codeAt, newTotpSecret, otpauthUrl, verifyTotp } from '../../lib/totp.js';
import { notifyUser } from '../../lib/notify.js';
import { sendCodeEmail } from '../../lib/mailer.js';
import { logger } from '../../lib/logger.js';
import { env } from '../../env.js';

/**
 * The desk's second factor.
 *
 * Only the desk: a student, a shop or a driver signs in with a password and
 * gets on with their day. The admin account can change a role, approve a
 * landlord, or stop somebody's account, and that is the one worth a second
 * proof.
 */
const RECOVERY_CODE_COUNT = 10;

const hashRecoveryCode = (code: string): string => createHash('sha256').update(code.trim().toUpperCase()).digest('hex');

export type MfaState = { enrolled: boolean; enabledAt: string | null };

export async function mfaState(prisma: PrismaClient, userId: string): Promise<MfaState> {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { mfaSecret: true, mfaEnabledAt: true } });
  return { enrolled: Boolean(row?.mfaSecret), enabledAt: row?.mfaEnabledAt?.toISOString() ?? null };
}

/** A fresh secret, stored sealed and not yet in force. */
export async function beginEnrolment(prisma: PrismaClient, userId: string, account: string): Promise<{ secret: string; otpauthUrl: string }> {
  const existing = await prisma.user.findUnique({ where: { id: userId }, select: { mfaEnabledAt: true } });
  if (existing?.mfaEnabledAt) {
    throw new HttpError(409, 'CONFLICT', 'This account already has a second factor. Turn it off first if you are replacing the phone.');
  }
  const secret = newTotpSecret();
  await prisma.user.update({ where: { id: userId }, data: { mfaSecret: seal(secret), mfaEnabledAt: null, mfaLastStep: null } });
  return { secret, otpauthUrl: otpauthUrl(secret, account) };
}

/**
 * A code is checked against the sealed seed and against the last step it was
 * used at: a code that has already opened a door cannot open it again inside
 * the thirty seconds it lives for.
 */
async function checkCode(prisma: PrismaClient, userId: string, code: string): Promise<number> {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { mfaSecret: true, mfaLastStep: true } });
  if (!row?.mfaSecret) throw new HttpError(403, 'MFA_REQUIRED', 'Set up the second factor on this account first.');
  const result = verifyTotp(open(row.mfaSecret), code);
  if (!result.ok || result.step === null) throw new HttpError(401, 'MFA_CODE_INVALID', 'That code is not right, or it has expired.');
  if (row.mfaLastStep !== null && result.step <= row.mfaLastStep) {
    throw new HttpError(401, 'MFA_CODE_INVALID', 'That code has already been used. Wait for the next one.');
  }
  return result.step;
}

/** Turns it on, and hands back the recovery codes exactly once. */
export async function finishEnrolment(prisma: PrismaClient, userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
  const step = await checkCode(prisma, userId, code);
  const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, () => randomBytes(5).toString('hex').toUpperCase());
  await prisma.user.update({
    where: { id: userId },
    data: {
      mfaEnabledAt: new Date(),
      mfaLastStep: step,
      mfaRecoveryCodes: recoveryCodes.map(hashRecoveryCode),
    },
  });
  return { recoveryCodes };
}

export async function disableMfa(prisma: PrismaClient, userId: string, proof: string): Promise<void> {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { mfaSecret: true, mfaEnabledAt: true, mfaRecoveryCodes: true } });
  if (!row?.mfaSecret || !row.mfaEnabledAt) throw new HttpError(409, 'CONFLICT', 'There is no second factor on this account.');
  /* A code from the app, or one recovery code: a person who lost the phone
     still has to prove something. */
  const asRecovery = hashRecoveryCode(proof);
  const usesRecovery = row.mfaRecoveryCodes.includes(asRecovery);
  if (usesRecovery) {
    await prisma.user.update({
      where: { id: userId },
      data: { mfaRecoveryCodes: row.mfaRecoveryCodes.filter((hash) => hash !== asRecovery) },
    });
  } else {
    await checkCode(prisma, userId, proof);
  }
  await prisma.user.update({
    where: { id: userId },
    data: { mfaSecret: null, mfaEnabledAt: null, mfaRecoveryCodes: [], mfaLastStep: null },
  });
}

/** A recovery code, spent the moment it is used. */
export async function useRecoveryCode(prisma: PrismaClient, userId: string, code: string): Promise<boolean> {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { mfaRecoveryCodes: true } });
  const hash = hashRecoveryCode(code);
  if (!row?.mfaRecoveryCodes.includes(hash)) return false;
  await prisma.user.update({ where: { id: userId }, data: { mfaRecoveryCodes: row.mfaRecoveryCodes.filter((value) => value !== hash) } });
  return true;
}

/** For a test that needs a live code without a phone. */
export const currentCode = (secret: string): string => codeAt(secret);

/* ---- losing the phone --------------------------------------------------
   Two ways back, neither of them a back door. Another admin with a working
   code can clear the factor for the person who lost theirs, and that is
   recorded against the admin who did it. A desk with nobody else in it waits
   twenty-four hours on a code sent to the mailbox, and everybody is told the
   moment the wait starts.
   ------------------------------------------------------------------------ */

const RECOVERY_WAIT_HOURS = 24;
const MAX_RECOVERY_ATTEMPTS = 5;

const clearSecondFactor = (userId: string) => ({
  where: { id: userId },
  data: { mfaSecret: null, mfaEnabledAt: null, mfaRecoveryCodes: [], mfaLastStep: null },
});

/** Another admin, with their own code in hand, clears a lost device. */
export async function resetForColleague(
  prisma: PrismaClient,
  actor: { id: string; fullName: string },
  targetId: string,
  reason: string,
): Promise<{ reset: true }> {
  if (actor.id === targetId) {
    throw new HttpError(409, 'CONFLICT', 'Use the twenty-four hour recovery instead: an admin cannot clear his own factor with his own code.');
  }
  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, role: true, fullName: true, email: true, mfaEnabledAt: true },
  });
  if (!target) throw new HttpError(404, 'NOT_FOUND', 'That account does not exist.');
  if (target.role !== 'ADMIN') throw new HttpError(409, 'CONFLICT', 'That account does not carry a second factor.');
  if (!target.mfaEnabledAt) throw new HttpError(409, 'CONFLICT', 'That account has no second factor to clear.');

  await prisma.$transaction(async (tx) => {
    await tx.user.update(clearSecondFactor(targetId));
    await tx.mfaRecoveryRequest.updateMany({ where: { userId: targetId, usedAt: null }, data: { usedAt: new Date() } });
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'MFA_RESET_BY_ADMIN',
        entityType: 'User',
        entityId: targetId,
        before: { mfaEnabledAt: target.mfaEnabledAt?.toISOString() ?? null },
        after: { mfaEnabledAt: null, reason },
      },
    });
  });

  await notifyUser(
    prisma,
    targetId,
    'ACCOUNT',
    ['اتشال التحقق بخطوتين من حسابك', `${actor.fullName} شال التحقق بخطوتين من حسابك في المكتب. لو مش انت اللي طلبت ده، كلّم الإدارة فورًا.`],
    ['Your second factor was cleared', `${actor.fullName} cleared the second factor on your desk account. If you did not ask for this, tell the administration now.`],
    { action: 'MFA_RESET' },
  );
  return { reset: true };
}

/** Nobody else in the desk: a code to the mailbox, and a day to think it over. */
export async function requestEmailRecovery(
  prisma: PrismaClient,
  userId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null; locale: 'AR' | 'EN' },
): Promise<{ availableAt: string; code?: string }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, fullName: true, role: true, status: true, mfaEnabledAt: true },
  });
  if (!user || user.role !== 'ADMIN' || user.status !== 'ACTIVE') {
    throw new HttpError(403, 'FORBIDDEN', 'This path belongs to a desk account.');
  }
  if (!user.mfaEnabledAt) throw new HttpError(409, 'CONFLICT', 'There is no second factor on this account.');

  const others = await prisma.user.count({
    where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null, id: { not: userId } },
  });
  if (others > 0) {
    throw new HttpError(409, 'CONFLICT', 'Another admin can clear it for you straight away: ask them, and you do not have to wait a day.');
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const availableAt = new Date(Date.now() + RECOVERY_WAIT_HOURS * 3600_000);
  await prisma.$transaction(async (tx) => {
    await tx.mfaRecoveryRequest.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
    await tx.mfaRecoveryRequest.create({
      data: {
        userId,
        codeHash: hashRecoveryCode(code),
        availableAt,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: 'MFA_RECOVERY_REQUESTED',
        entityType: 'User',
        entityId: userId,
        after: { availableAt: availableAt.toISOString() },
      },
    });
  });

  const sent = await sendCodeEmail(user.email, code, 'MFA_RECOVERY', meta.locale);
  if (!sent) logger.warn('mfa_recovery_email_not_sent', { userId });

  /* Everybody hears about it at once: the owner in the app, so a request they
     did not make is visible while there is still a day to stop it. */
  await notifyUser(
    prisma,
    userId,
    'ACCOUNT',
    ['طلب استرجاع للتحقق بخطوتين', `اتطلب استرجاع لحسابك، وهيشتغل بعد ٢٤ ساعة. لو مش انت اللي طلبته، غيّر كلمة السر وكلّم الإدارة فورًا.`],
    ['A recovery was requested', `A recovery was requested for your account and it takes effect in 24 hours. If it was not you, change your password and tell the administration now.`],
    { action: 'MFA_RECOVERY_REQUESTED' },
  );

  /* The code only ever comes back where the code echo is allowed, which is
     never production: without a mail provider configured a local run has no
     other way to see it, and the switch is the same one the verification
     codes already use. */
  return { availableAt: availableAt.toISOString(), ...(env.allowCodeEcho ? { code } : {}) };
}

export async function confirmEmailRecovery(
  prisma: PrismaClient,
  userId: string,
  code: string,
): Promise<{ cleared: true }> {
  const request = await prisma.mfaRecoveryRequest.findFirst({
    where: { userId, usedAt: null },
    orderBy: { requestedAt: 'desc' },
  });
  if (!request) throw new HttpError(404, 'NOT_FOUND', 'There is no recovery waiting for this account.');
  if (request.attempts >= MAX_RECOVERY_ATTEMPTS) {
    throw new HttpError(429, 'RATE_LIMITED', 'Too many wrong codes on this request. Ask for a new one.');
  }
  if (hashRecoveryCode(code) !== request.codeHash) {
    await prisma.mfaRecoveryRequest.update({ where: { id: request.id }, data: { attempts: { increment: 1 } } });
    throw new HttpError(401, 'MFA_CODE_INVALID', 'That code is not the one that was sent.');
  }
  if (request.availableAt.getTime() > Date.now()) {
    const hoursLeft = Math.ceil((request.availableAt.getTime() - Date.now()) / 3600_000);
    throw new HttpError(409, 'CONFLICT', `The waiting period is not over: about ${hoursLeft} hours to go. Nothing was changed.`);
  }

  await prisma.$transaction(async (tx) => {
    await tx.mfaRecoveryRequest.update({ where: { id: request.id }, data: { usedAt: new Date() } });
    await tx.user.update(clearSecondFactor(userId));
    await tx.auditLog.create({
      data: { actorId: userId, action: 'MFA_RECOVERY_COMPLETED', entityType: 'User', entityId: userId },
    });
  });

  await notifyUser(
    prisma,
    userId,
    'ACCOUNT',
    ['التحقق بخطوتين اتشال', 'الاسترجاع اتنفّذ بعد المهلة، والتحقق بخطوتين اتشال. فعّله تاني من صفحة حسابك على طول.'],
    ['Your second factor was cleared', 'The recovery went through after the waiting period and the second factor is off. Turn it on again from your account page.'],
    { action: 'MFA_RECOVERY_COMPLETED' },
  );
  return { cleared: true };
}

/* ---- the code at the door ----------------------------------------------
   A right password for the desk buys a challenge, not a session. The session
   is minted only after the code (or one recovery code) is proved, so a stolen
   password on its own still opens nothing, and five wrong codes close the
   challenge for good.
   ------------------------------------------------------------------------ */

const CHALLENGE_MINUTES = 10;
const CHALLENGE_ATTEMPTS = 5;

export async function beginChallenge(
  prisma: PrismaClient,
  userId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null },
): Promise<string> {
  const challenge = await prisma.mfaChallenge.create({
    data: {
      userId,
      expiresAt: new Date(Date.now() + CHALLENGE_MINUTES * 60_000),
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
    },
    select: { id: true },
  });
  return challenge.id;
}

/** Proves the second factor for a pending sign-in, once. */
export async function completeChallenge(
  prisma: PrismaClient,
  challengeId: string,
  proof: string,
): Promise<{ userId: string }> {
  const challenge = await prisma.mfaChallenge.findUnique({ where: { id: challengeId } });
  if (!challenge || challenge.usedAt || challenge.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(401, 'UNAUTHORIZED', 'That sign-in attempt has expired. Start again.');
  }
  if (challenge.attempts >= CHALLENGE_ATTEMPTS) {
    throw new HttpError(429, 'RATE_LIMITED', 'Too many wrong codes on this sign-in. Start again.');
  }

  const user = await prisma.user.findUnique({
    where: { id: challenge.userId },
    select: { id: true, status: true, deletedAt: true },
  });
  if (!user || user.deletedAt || user.status !== 'ACTIVE') {
    throw new HttpError(403, 'FORBIDDEN', 'This account is not active. Contact support.');
  }

  /* Either the six digits, or one of the ten recovery codes if the phone is
     gone. Both are single use, and the recovery code is spent the moment it
     opens a door. */
  let proved = false;
  if (/^\d{6}$/.test(proof)) {
    try {
      const step = await checkCode(prisma, challenge.userId, proof);
      await prisma.user.update({ where: { id: challenge.userId }, data: { mfaLastStep: step } });
      proved = true;
    } catch {
      proved = false;
    }
  }
  if (!proved) proved = await useRecoveryCode(prisma, challenge.userId, proof);

  if (!proved) {
    await prisma.mfaChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    throw new HttpError(401, 'MFA_CODE_INVALID', 'That code is not right, or it has expired.');
  }

  await prisma.mfaChallenge.update({ where: { id: challenge.id }, data: { usedAt: new Date() } });
  return { userId: challenge.userId };
}
