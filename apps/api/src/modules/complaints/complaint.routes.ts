import { Router } from 'express';
import { sensitiveLimit } from '../../lib/rate-limit.js';
import { randomBytes } from 'node:crypto';
import { ComplaintStatus, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

/**
 * A complaint is the student's record of something that went wrong, and the
 * admin's queue of things to answer. Both sides read the same row: the student
 * never sees the internal note, the admin always sees who wrote it, and every
 * decision lands in the audit log with a name and a time.
 */
const TARGETS = ['TRIP', 'PROPERTY', 'RESTAURANT', 'OFFER', 'USER', 'OTHER'] as const;
const CATEGORIES = ['ORDER', 'RIDE', 'HOUSING', 'RESERVATION', 'ACCOUNT', 'PAYMENT', 'OTHER'] as const;
const DECISIONS = ['IN_REVIEW', 'RESOLVED', 'REJECTED', 'CLOSED'] as const;

const reference = () => `SAHL-C-${randomBytes(6).toString('hex').toUpperCase()}`;

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw HttpError.validation(parsed.error.issues);
  return parsed.data;
}

const createInput = z.object({
  targetType: z.enum(TARGETS).default('OTHER'),
  targetId: z.string().trim().max(64).optional(),
  category: z.enum(CATEGORIES),
  description: z.string().trim().min(10).max(1500),
});

const decideInput = z.object({
  decision: z.enum(DECISIONS),
  resolution: z.string().trim().max(1000).optional(),
});

export const complaintRouter = Router();
/* No router-level guard: this router sits on /api/v1, and a guard there answers
   every unknown path with 401 instead of letting the 404 through. Each route
   asks for the sign-in itself. */

complaintRouter.post(
  '/me/complaints',
  requireAuth,
  sensitiveLimit({ windowMs: 60 * 60_000, limit: 10, name: 'complaint' }),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const input = parse(createInput, req.body);
    const reporterId = req.auth!.userId;

    const complaint = await prisma.complaint.create({
      data: {
        reference: reference(),
        reporterId,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        category: input.category,
        description: input.description,
        status: 'OPEN',
      },
      select: { id: true, reference: true, status: true, createdAt: true },
    });

    sendData(
      res,
      {
        complaint: {
          id: complaint.id,
          reference: complaint.reference,
          status: complaint.status,
          createdAt: complaint.createdAt.toISOString(),
        },
      },
      201,
    );
  }),
);

complaintRouter.get(
  '/me/complaints',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const rows = await prisma.complaint.findMany({
      where: { reporterId: req.auth!.userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        reference: true,
        targetType: true,
        targetId: true,
        category: true,
        description: true,
        status: true,
        resolution: true,
        resolvedAt: true,
        createdAt: true,
      },
    });
    sendData(res, {
      complaints: rows.map((row) => ({
        id: row.id,
        reference: row.reference,
        targetType: row.targetType,
        targetId: row.targetId,
        category: row.category,
        description: row.description,
        status: row.status,
        resolution: row.resolution,
        resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  }),
);

export const adminComplaintRouter = Router();
adminComplaintRouter.use(requireAuth, requireRole('ADMIN'));

adminComplaintRouter.get(
  '/complaints',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const wanted = String(req.query.status ?? 'OPEN').toUpperCase();
    const where: Prisma.ComplaintWhereInput =
      wanted === 'ALL'
        ? {}
        : wanted === 'OPEN'
          ? { status: { in: [ComplaintStatus.OPEN, ComplaintStatus.IN_REVIEW] } }
          : { status: wanted as ComplaintStatus };

    const [rows, counts] = await Promise.all([
      prisma.complaint.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }],
        take: 40,
        select: {
          id: true,
          reference: true,
          targetType: true,
          targetId: true,
          category: true,
          description: true,
          status: true,
          resolution: true,
          resolvedAt: true,
          createdAt: true,
          reporter: { select: { fullName: true, email: true, phone: true, role: true } },
        },
      }),
      prisma.complaint.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    sendData(res, {
      complaints: rows.map((row) => ({
        id: row.id,
        reference: row.reference,
        targetType: row.targetType,
        targetId: row.targetId,
        category: row.category,
        description: row.description,
        status: row.status,
        resolution: row.resolution,
        resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        reporter: row.reporter,
      })),
      counts: counts.map((row) => ({ status: row.status, count: row._count._all })),
    });
  }),
);

adminComplaintRouter.post(
  '/complaints/:complaintId/decision',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const complaintId = String(req.params.complaintId);
    const input = parse(decideInput, req.body);
    if (input.decision !== 'IN_REVIEW' && !input.resolution) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'Write what was done before closing the complaint.');
    }

    const existing = await prisma.complaint.findUnique({
      where: { id: complaintId },
      select: { id: true, reference: true, status: true, reporterId: true, resolution: true },
    });
    if (!existing) throw HttpError.notFound('That complaint does not exist.');

    const now = new Date();
    const closed = input.decision !== 'IN_REVIEW';
    const updated = await prisma.$transaction(async (tx) => {
      const moved = await tx.complaint.updateMany({
        where: { id: existing.id, status: existing.status },
        data: {
          status: input.decision,
          resolution: input.resolution ?? existing.resolution ?? null,
          handledById: req.auth!.userId,
          resolvedAt: closed ? now : null,
        },
      });
      if (moved.count === 0) throw new HttpError(409, 'CONFLICT', 'That complaint moved a moment ago.');
      const row = await tx.complaint.findUniqueOrThrow({
        where: { id: existing.id },
        select: { id: true, reference: true, status: true, resolution: true, resolvedAt: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.auth!.userId,
          action: 'COMPLAINT_DECIDED',
          entityType: 'Complaint',
          entityId: existing.id,
          before: { status: existing.status, resolution: existing.resolution },
          after: { status: row.status, resolution: row.resolution },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      });
      if (closed) {
        await tx.notification.create({
          data: {
            userId: existing.reporterId,
            type: 'COMPLAINT',
            titleAr: `شكوى ${row.reference}`,
            titleEn: `Complaint ${row.reference}`,
            bodyAr:
              row.status === 'REJECTED'
                ? `شكوتك اتقفلت: ${row.resolution ?? ''}`.trim()
                : `شكوتك اتحلت: ${row.resolution ?? ''}`.trim(),
            bodyEn:
              row.status === 'REJECTED'
                ? `Your complaint was closed: ${row.resolution ?? ''}`.trim()
                : `Your complaint was answered: ${row.resolution ?? ''}`.trim(),
            data: { reference: row.reference, complaintId: row.id },
          },
        });
      }
      return row;
    });

    sendData(res, {
      complaint: {
        id: updated.id,
        reference: updated.reference,
        status: updated.status,
        resolution: updated.resolution,
        resolvedAt: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
      },
    });
  }),
);
