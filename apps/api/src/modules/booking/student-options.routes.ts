import { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { sensitiveLimit } from '../../lib/rate-limit.js';

/**
 * The three things a student can ask for after signing in.
 *
 * "I have a car", "I am looking for a flat" and "I saw a good place" are not
 * buttons that change a role: each one is a request that waits for the desk,
 * because the owner's rule is that becoming a driver or a landlord is approved by
 * a person. The request says what the student wants and the desk answers with a
 * reason either way.
 */
export const studentOptionsRouter = Router();

const KINDS = ['CAR', 'HOUSING', 'PLACE'] as const;

const createInput = z
  .object({
    kind: z.enum(KINDS),
    note: z.string().trim().min(10).max(600),
    placeName: z.string().trim().max(120).optional(),
    area: z.string().trim().max(80).optional(),
  })
  .strict();

const decisionInput = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    reason: z.string().trim().min(3).max(400),
  })
  .strict();

const shape = (row: {
  id: string;
  kind: string;
  note: string;
  placeName: string | null;
  area: string | null;
  status: string;
  decisionReason: string | null;
  decidedAt: Date | null;
  createdAt: Date;
}) => ({
  id: row.id,
  kind: row.kind,
  note: row.note,
  placeName: row.placeName,
  area: row.area,
  status: row.status,
  decisionReason: row.decisionReason,
  decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
  createdAt: row.createdAt.toISOString(),
});

studentOptionsRouter.post(
  '/me/options',
  requireAuth,
  requireRole('STUDENT', 'ADMIN'),
  sensitiveLimit({ windowMs: 60 * 60_000, limit: 6, name: 'student-option' }),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const input = createInput.parse(req.body);
    if (input.kind === 'PLACE' && !input.placeName) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'Tell us the name of the place you saw.', { field: 'placeName' });
    }
    const open = await prisma.studentOptionRequest.findFirst({
      where: { userId: req.auth!.userId, kind: input.kind, status: 'SUBMITTED' },
      select: { id: true },
    });
    if (open) {
      throw new HttpError(409, 'CONFLICT', 'You already have one of these waiting for an answer.', { requestId: open.id });
    }
    const created = await prisma.studentOptionRequest.create({
      data: {
        userId: req.auth!.userId,
        kind: input.kind,
        note: input.note,
        placeName: input.placeName ?? null,
        area: input.area ?? null,
      },
    });
    sendData(res, { request: shape(created) }, 201);
  }),
);

studentOptionsRouter.get(
  '/me/options',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const rows = await prisma.studentOptionRequest.findMany({
      where: { userId: req.auth!.userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    sendData(res, { requests: rows.map(shape) });
  }),
);

/* ------------------------------------------------------------------- the desk */

studentOptionsRouter.get(
  '/admin/options',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const raw = String(req.query.status ?? 'SUBMITTED').toUpperCase();
    const wanted = raw === 'ALL' ? 'ALL' : raw;
    if (wanted !== 'ALL' && !['SUBMITTED', 'APPROVED', 'REJECTED'].includes(wanted)) {
      throw HttpError.validation([{ path: ['status'], message: 'A request is SUBMITTED, APPROVED or REJECTED, or ALL.' }]);
    }
    const rows = await prisma.studentOptionRequest.findMany({
      where: wanted === 'ALL' ? {} : { status: wanted },
      orderBy: { createdAt: 'asc' },
      take: 60,
      include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
    });
    sendData(res, {
      requests: rows.map((row) => ({
        ...shape(row),
        student: { id: row.user.id, name: row.user.fullName, email: row.user.email, phone: row.user.phone },
      })),
    });
  }),
);

studentOptionsRouter.post(
  '/admin/options/:id/decision',
  requireAuth,
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const input = decisionInput.parse(req.body);
    const existing = await prisma.studentOptionRequest.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, userId: true, kind: true, status: true },
    });
    if (!existing) throw HttpError.notFound('That request does not exist.');
    if (existing.status !== 'SUBMITTED') {
      throw new HttpError(409, 'CONFLICT', 'That request has already been answered.');
    }
    const updated = await prisma.$transaction(async (tx) => {
      /* Conditional on the status inside the transaction: two admins answering
         the same request at the same moment used to both win. */
      const moved = await tx.studentOptionRequest.updateMany({
        where: { id: existing.id, status: 'SUBMITTED' },
        data: {
          status: input.decision,
          decisionReason: input.reason,
          decidedAt: new Date(),
          handledById: req.auth!.userId,
        },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That request moved a moment ago.');
      const row = await tx.studentOptionRequest.findUniqueOrThrow({ where: { id: existing.id } });

      /* Approving a request used to change nothing: the student read "accepted"
         and then hit a 403 because he was still a student. The approval now moves
         him to the role the request was about, and the verification gate is what
         still stands between him and publishing. */
      const wantedRole =
        input.decision === 'APPROVED'
          ? existing.kind === 'CAR'
            ? 'DRIVER'
            : existing.kind === 'HOUSING'
              ? 'PROPERTY_OWNER'
              : null
          : null;
      /* The role is never touched: a driver who stops being able to order food is
         not a driver, he is a locked-out student. The approval opens the profile
         the provider gates look for, and verification still stands between him
         and publishing. */
      if (wantedRole === 'DRIVER') {
        await tx.driverProfile.upsert({
          where: { userId: existing.userId },
          create: { userId: existing.userId },
          update: {},
        });
      }
      if (wantedRole === 'PROPERTY_OWNER') {
        await tx.propertyOwnerProfile.upsert({
          where: { userId: existing.userId },
          create: { userId: existing.userId },
          update: {},
        });
      }
      await tx.notification.create({
        data: {
          userId: existing.userId,
          type: 'SYSTEM',
          titleAr: input.decision === 'APPROVED' ? 'طلبك اتقبل' : 'طلبك محتاج تعديل',
          titleEn: input.decision === 'APPROVED' ? 'Your request was approved' : 'Your request needs a change',
          bodyAr: wantedRole
            ? `${input.reason} — كمّل التحقق من حسابك عشان تقدر تنشر.`
            : input.reason,
          bodyEn: wantedRole
            ? `${input.reason} — finish verifying your account so you can publish.`
            : input.reason,
        },
      });
      return row;
    });
    sendData(res, { request: shape(updated) });
  }),
);
