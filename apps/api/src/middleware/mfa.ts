import type { NextFunction, Request, Response } from 'express';
import { getPrisma } from '../db/prisma.js';
import { HttpError } from '../lib/http.js';
import { open } from '../lib/seal.js';
import { verifyTotp } from '../lib/totp.js';

/** Where the desk keeps its second-factor policy. */
export const MFA_POLICY_KEY = 'mfa_required';

/** The code a caller sends with a sensitive action. */
const readCode = (req: Request): string => {
  const header = req.get('x-mfa-code');
  const body = (req.body as { mfaCode?: unknown } | undefined)?.mfaCode;
  const value = typeof header === 'string' && header.trim() ? header : typeof body === 'string' ? body : '';
  return value.replace(/\s+/g, '');
};

/**
 * A second proof for the actions that change who somebody is or whether they
 * can trade at all: a role change, a new admin, a suspension, a verification
 * decision. The code is checked against the sealed seed and against the last
 * step it was spent at, so a code lifted off the screen cannot be replayed.
 *
 * An account with no second factor is refused once the desk is required to
 * carry one, and that requirement is on in production.
 */
export async function requireMfa(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const prisma = getPrisma();
  if (!prisma) return next(new HttpError(503, 'DATABASE_NOT_CONFIGURED', 'The database is not configured.'));
  const userId = req.auth?.userId;
  if (!userId) return next(new HttpError(401, 'UNAUTHORIZED', 'Sign in first.'));

  /* The desk answers nobody (owner, 22 Dec 2026): an administrator deciding on a
     document, publishing a listing or changing an account does it with the
     password they signed in with. A code in front of that decision is a queue of
     one person waiting for their own phone. */
  if (req.auth?.role === 'ADMIN') return next();

  /* Optional, and off until the desk turns it on: the switch lives in the
     platform settings, and its absence means off. */
  const policy = await prisma.platformSetting.findUnique({ where: { key: MFA_POLICY_KEY } });
  const required = policy ? policy.value === 'true' : false;
  if (!required) return next();

  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { mfaSecret: true, mfaEnabledAt: true, mfaLastStep: true },
  });

  if (!row?.mfaSecret || !row.mfaEnabledAt) {
    /* The desk asked for a second factor and this account has none: it is told
       to set one up rather than being locked out of its own decision. */
    return next(
      new HttpError(403, 'MFA_REQUIRED', 'Turn on the second factor for this account before this action.'),
    );
  }

  const code = readCode(req);
  if (!/^\d{6}$/.test(code)) {
    return next(new HttpError(403, 'MFA_REQUIRED', 'This action needs the six digit code from your authenticator.'));
  }
  const result = verifyTotp(open(row.mfaSecret), code);
  if (!result.ok || result.step === null) {
    return next(new HttpError(401, 'MFA_CODE_INVALID', 'That code is not right, or it has expired.'));
  }
  if (row.mfaLastStep !== null && result.step <= row.mfaLastStep) {
    return next(new HttpError(401, 'MFA_CODE_INVALID', 'That code has already been used. Wait for the next one.'));
  }
  await prisma.user.update({ where: { id: userId }, data: { mfaLastStep: result.step } });
  next();
}
