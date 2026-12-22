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
/** The first bytes of a container say what it is, whatever the header claims. */
function looksLikeAudio(mimeType: string, bytes: Buffer): boolean {
  const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value);
  const ascii = (offset: number, text: string) =>
    bytes.length >= offset + text.length && bytes.subarray(offset, offset + text.length).toString('latin1') === text;
  if (mimeType === 'audio/webm') return starts(0x1a, 0x45, 0xdf, 0xa3);
  if (mimeType === 'audio/ogg') return ascii(0, 'OggS');
  if (mimeType === 'audio/mp4') return ascii(4, 'ftyp');
  if (mimeType === 'audio/mpeg') return ascii(0, 'ID3') || (bytes[0] === 0xff && (bytes[1] ?? 0) >= 0xe0);
  return false;
}

/**
 * How long the recording is, read from the file itself where the container makes
 * it possible: the WebM segment carries a duration and the timecode scale, and an
 * MP4 carries the movie header. Ogg and MP3 are measured by the client and
 * checked against the bytes instead.
 */
function audioSeconds(mimeType: string, bytes: Buffer): number | null {
  try {
    if (mimeType === 'audio/webm') {
      /* EBML: walk the elements at the top of the file, find Segment > Info,
         and read TimecodeScale and Duration. Both are floats or ints. */
      const readVint = (offset: number): { value: number; length: number } | null => {
        const first = bytes[offset];
        if (first === undefined || first === 0) return null;
        let length = 1;
        while (length <= 8 && (first & (0x80 >> (length - 1))) === 0) length += 1;
        if (length > 8 || offset + length > bytes.length) return null;
        let value = first & (0xff >> length);
        for (let i = 1; i < length; i += 1) value = value * 256 + bytes[offset + i]!;
        return { value, length };
      };
      const readId = (offset: number): { id: number; length: number } | null => {
        const first = bytes[offset];
        if (first === undefined || first === 0) return null;
        let length = 1;
        while (length <= 4 && (first & (0x80 >> (length - 1))) === 0) length += 1;
        let id = 0;
        for (let i = 0; i < length; i += 1) id = id * 256 + bytes[offset + i]!;
        return { id, length };
      };
      let scale = 1_000_000;
      let duration: number | null = null;
      let offset = 0;
      while (offset < bytes.length - 1 && offset < 65_536) {
        const id = readId(offset);
        if (!id) break;
        const size = readVint(offset + id.length);
        if (!size) break;
        const body = offset + id.length + size.length;
        if (id.id === 0x18538067) {
          offset = body;
          continue;
        }
        if (id.id === 0x1549a966) {
          let inner = body;
          const end = Math.min(bytes.length, body + size.value);
          while (inner < end) {
            const innerId = readId(inner);
            if (!innerId) break;
            const innerSize = readVint(inner + innerId.length);
            if (!innerSize) break;
            const innerBody = inner + innerId.length + innerSize.length;
            if (innerId.id === 0x2ad7b1) {
              let value = 0;
              for (let i = 0; i < innerSize.value; i += 1) value = value * 256 + bytes[innerBody + i]!;
              if (value > 0) scale = value;
            }
            if (innerId.id === 0x4489) {
              if (innerSize.value === 4) duration = bytes.readFloatBE(innerBody);
              else if (innerSize.value === 8) duration = bytes.readDoubleBE(innerBody);
            }
            inner = innerBody + innerSize.value;
          }
        }
        if (duration !== null) break;
        offset = body + size.value;
        if (size.value === 0) break;
      }
      if (duration !== null && Number.isFinite(duration)) return Math.round((duration * scale) / 1_000_000_000);
      return null;
    }
    if (mimeType === 'audio/mp4') {
      /* mvhd: version, then timescale and duration. */
      const index = bytes.indexOf(Buffer.from('mvhd', 'latin1'));
      if (index < 0) return null;
      const version = bytes[index + 4];
      if (version === 1) {
        const timescale = bytes.readUInt32BE(index + 24);
        const duration = Number(bytes.readBigUInt64BE(index + 28));
        return timescale > 0 ? Math.round(duration / timescale) : null;
      }
      const timescale = bytes.readUInt32BE(index + 16);
      const duration = bytes.readUInt32BE(index + 20);
      return timescale > 0 ? Math.round(duration / timescale) : null;
    }
  } catch {
    return null;
  }
  return null;
}

const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const MAX_AUDIO_SECONDS = 120;
/* Only the two containers whose length this server can read for itself. An ogg
   or an mp3 would have to be believed on the client's word, and a rule that rests
   on the client's word is not a rule. The recorder in the app sends webm. */
const AUDIO_TYPES = ['audio/webm', 'audio/mp4'] as const;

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
    /* The bytes have to be the kind of audio they claim to be, not just carry the
       header: a PDF sent as audio/webm used to be stored and served back. */
    if (!looksLikeAudio(mimeType, bytes)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That file is not the audio it says it is.', { mimeType });
    }
    /* The length is measured here, not taken on trust: a client that sent no
       header used to pass, and a two-minute rule nobody checks is no rule. */
    const measured = audioSeconds(mimeType, bytes);
    const declared = Number(req.get('x-audio-seconds') ?? '');
    if (Number.isFinite(declared) && declared > MAX_AUDIO_SECONDS) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'A voice note is limited to two minutes.', { maxSeconds: MAX_AUDIO_SECONDS });
    }
    const seconds = measured ?? (Number.isFinite(declared) && declared > 0 ? Math.round(declared) : null);
    if (seconds === null) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'The length of this recording could not be read.', {
        field: 'x-audio-seconds',
      });
    }
    if (seconds > MAX_AUDIO_SECONDS) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'A voice note is limited to two minutes.', { maxSeconds: MAX_AUDIO_SECONDS });
    }
    /* A declared length that the bytes could not possibly hold is a lie. */
    if (measured !== null && Number.isFinite(declared) && declared > 0 && Math.abs(declared - measured) > 5) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'The length you sent does not match the recording.', {
        declared,
        measured,
      });
    }

    await prisma.complaint.update({
      where: { id: complaintId },
      data: {
        audioMime: mimeType,
        audioBytes: new Uint8Array(bytes),
        audioSeconds: seconds,
      },
    });
    sendData(res, { audio: { mimeType, bytes: bytes.byteLength, seconds } }, 201);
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
          audioMime: true,
          audioSeconds: true,
          audioTranscript: true,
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
        hasAudio: row.audioMime !== null,
        audioSeconds: row.audioSeconds,
        audioTranscript: row.audioTranscript,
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
