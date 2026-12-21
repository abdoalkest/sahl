import { Router } from 'express';
import express from 'express';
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

/* ---------------------------------------------------------------- a voice note

A complaint can be spoken. The bytes are capped, the type has to be an audio type
the browser actually records, and there is no public address for them: the
reporter and the desk read them through these two routes and nobody else. */
const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const MAX_AUDIO_SECONDS = 120;
const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'] as const;

complaintRouter.post(
  '/me/complaints/:complaintId/audio',
  requireAuth,
  sensitiveLimit({ windowMs: 60 * 60_000, limit: 10, name: 'complaint-audio' }),
  express.raw({ type: () => true, limit: MAX_AUDIO_BYTES }),
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const complaintId = String(req.params.complaintId);
    const owned = await prisma.complaint.findFirst({ where: { id: complaintId, reporterId: req.auth!.userId }, select: { id: true } });
    if (!owned) throw HttpError.notFound('That complaint does not exist.');

    const mimeType = (req.get('content-type') ?? '').split(';')[0]?.trim() ?? '';
    if (!AUDIO_TYPES.includes(mimeType as (typeof AUDIO_TYPES)[number])) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'A voice note has to be a webm, ogg, mp4 or mpeg audio file.', {
        allowed: AUDIO_TYPES,
      });
    }
    const raw: unknown = req.body;
    const bytes: Buffer = Buffer.isBuffer(raw) ? raw : Buffer.alloc(0);
    if (bytes.byteLength === 0) throw new HttpError(422, 'VALIDATION_ERROR', 'The recording is empty.');
    if (bytes.byteLength > MAX_AUDIO_BYTES) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'A voice note is limited to two minutes.', { maxBytes: MAX_AUDIO_BYTES });
    }
    const declared = Number(req.get('x-audio-seconds') ?? '0');
    if (Number.isFinite(declared) && declared > MAX_AUDIO_SECONDS) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'A voice note is limited to two minutes.', { maxSeconds: MAX_AUDIO_SECONDS });
    }

    await prisma.complaint.update({
      where: { id: complaintId },
      data: {
        audioMime: mimeType,
        audioBytes: new Uint8Array(bytes),
        audioSeconds: Number.isFinite(declared) && declared > 0 ? Math.round(declared) : null,
      },
    });
    sendData(res, { audio: { mimeType, bytes: bytes.byteLength, seconds: Number.isFinite(declared) ? Math.round(declared) : null } }, 201);
  }),
);

/** The reporter's own recording. Never public: no id on its own opens this. */
complaintRouter.get(
  '/me/complaints/:complaintId/audio',
  requireAuth,
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const row = await prisma.complaint.findFirst({
      where: { id: String(req.params.complaintId), reporterId: req.auth!.userId },
      select: { audioMime: true, audioBytes: true },
    });
    if (!row?.audioBytes) throw HttpError.notFound('There is no recording on that complaint.');
    res.setHeader('content-type', row.audioMime ?? 'application/octet-stream');
    res.setHeader('cache-control', 'private, no-store');
    res.send(Buffer.from(row.audioBytes));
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

adminComplaintRouter.get(
  '/complaints/:complaintId/audio',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const row = await prisma.complaint.findUnique({
      where: { id: String(req.params.complaintId) },
      select: { audioMime: true, audioBytes: true },
    });
    if (!row?.audioBytes) throw HttpError.notFound('There is no recording on that complaint.');
    res.setHeader('content-type', row.audioMime ?? 'application/octet-stream');
    res.setHeader('cache-control', 'private, no-store');
    res.send(Buffer.from(row.audioBytes));
  }),
);

/** What the note says, typed by whoever listened to it. */
adminComplaintRouter.post(
  '/complaints/:complaintId/transcript',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const input = parse(z.object({ transcript: z.string().trim().min(1).max(4000) }), req.body);
    const updated = await prisma.complaint.updateMany({
      where: { id: String(req.params.complaintId) },
      data: { audioTranscript: input.transcript },
    });
    if (updated.count === 0) throw HttpError.notFound('That complaint does not exist.');
    sendData(res, { complaint: { id: String(req.params.complaintId), transcript: input.transcript } });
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
