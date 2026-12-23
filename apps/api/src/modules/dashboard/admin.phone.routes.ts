import { Router } from 'express';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { devCodeDelivery, issueCodeForAdmin } from '../auth/auth.service.js';

/**
 * The desk's code route, and nothing else. A mobile number is contact data:
 * it is never confirmed by a text message or by a click at the desk, because
 * the owner wants no mobile verification of any kind. What is left here is
 * re-issuing the email code for an account whose message did not arrive; the
 * code still goes to the mailbox on the account, never to the desk to read out.
 */
export const adminPhoneRouter = Router();

adminPhoneRouter.use(requireAuth, requireRole('ADMIN'));

adminPhoneRouter.post(
  '/codes/:userId',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const userId = String(req.params.userId);
    const purpose = 'EMAIL_VERIFICATION' as const;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, fullName: true, email: true, phone: true, emailVerifiedAt: true, phoneVerifiedAt: true },
    });
    if (!user) throw HttpError.notFound('That account does not exist.');
    if (purpose === 'EMAIL_VERIFICATION' && user.emailVerifiedAt) {
      throw new HttpError(409, 'CONFLICT', 'That email is already confirmed.');
    }
    const issued = await issueCodeForAdmin(prisma, user.id, purpose);
    await prisma.auditLog.create({
      data: {
        actorId: req.auth!.userId,
        action: 'VERIFICATION_CODE_ISSUED_BY_ADMIN',
        entityType: 'USER',
        entityId: user.id,
        after: { purpose },
      },
    });
    sendData(res, {
      code: devCodeDelivery ? issued.code : undefined,
      purpose,
      target: user.email,
      delivered: Boolean(issued.code),
      note: 'Sent to the address on the account. It expires in ten minutes.',
    });
  }),
);
