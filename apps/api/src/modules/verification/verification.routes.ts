import express, { Router } from 'express';
import type { Role } from '@sahl/shared';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { withAccountLock } from '../../lib/upload-lock.js';
import { ImageRejected, isImageType, reencodeImage } from '../../lib/images.js';
import { effectiveProviderRole, heldProviderRoles, requireAuth, requireRole } from '../../middleware/auth.js';
import { requireMfa } from '../../middleware/mfa.js';
import { contentHash, reviewUploadedDocument } from '../../lib/document-review.js';
import { logger } from '../../lib/logger.js';
import {
  assertAllowedDocument,
  looksLikeDeclaredType,
  newFileKey,
  readDocument,
  deleteDocument,
} from '../../lib/storage.js';
import {
  currentRequest,
  decide,
  openRequest,
  submitRequest,
  toSummary,
  VERIFIABLE_ROLES,
} from './verification.service.js';

/** Twenty documents and twenty-five megabytes per account per day. */
const UPLOADS_PER_DAY = 20;
const UPLOAD_BYTES_PER_DAY = 25 * 1024 * 1024;

export const verificationRouter = Router();

/** Who is asking, for routes that are open to the owner of the request. */
function requireUserId(userId: string | undefined): string {
  if (!userId) throw new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.');
  return userId;
}

// The current request for the signed-in provider, or null when none exists.
verificationRouter.get(
  '/mine',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req.auth?.userId);
    /* A student who was approved as a driver or a landlord keeps his student
       account, so his token still says STUDENT. The profile he holds is what
       makes these screens his, and the request already on file wins over the
       order the profiles are checked in. */
    const held: Role[] = VERIFIABLE_ROLES.includes(req.auth!.role)
      ? [req.auth!.role]
      : await heldProviderRoles(userId);
    if (held.length === 0) {
      sendData(res, { request: null, verifiable: false });
      return;
    }
    let request = null;
    for (const role of held) {
      request = await currentRequest(userId, role);
      if (request) break;
    }
    sendData(res, { request: request ? toSummary(request) : null, verifiable: true });
  }),
);

verificationRouter.post(
  '/requests',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req.auth?.userId);
    const role = await effectiveProviderRole(userId, req.auth!.role);
    if (!role) {
      throw new HttpError(403, 'FORBIDDEN', 'This account has no provider side to verify.');
    }
    const request = await openRequest(userId, role);
    sendData(res, { request: toSummary(request) }, 201);
  }),
);

// The file arrives as the raw body: the media type is the declared type, and
// the bytes must actually be that type.
verificationRouter.put(
  '/requests/:requestId/documents/:type',
  requireAuth,
  express.raw({
    type: ['image/jpeg', 'image/png', 'application/pdf'],
    limit: '5mb',
  }),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req.auth?.userId);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const requestId = String(req.params.requestId);
    const type = String(req.params.type);
    const request = await prisma.verificationRequest.findFirst({ where: { id: requestId, userId } });
    if (!request) throw HttpError.notFound('That request does not exist.');
    /* A request that says verified with nothing accepted on file is not
       verified: it is a request that still needs its papers, and the person has
       to be able to upload them. Refusing here left the account «موثّق» and
       «٠/٢ مستند» with no way out (owner, 25 Dec 2026). Only a suspension
       closes the door, and only the admin opens that. */
    if (request.status === 'SUSPENDED') {
      throw new HttpError(409, 'CONFLICT', 'This request is closed to new documents.', {
        status: request.status,
      });
    }
    if (request.status === 'VERIFIED') {
      const accepted = await prisma.verificationDocument.count({
        where: { verificationRequestId: request.id, status: 'ACCEPTED' },
      });
      const required = (await import('./verification.service.js')).requiredDocumentsFor(request.role);
      const covered = await prisma.verificationDocument.findMany({
        where: { verificationRequestId: request.id, status: 'ACCEPTED' },
        select: { type: true },
      });
      const coveredTypes = new Set(covered.map((document) => document.type));
      if (accepted > 0 && required.every((needed) => coveredTypes.has(needed))) {
        throw new HttpError(409, 'CONFLICT', 'This request is already verified.', { status: request.status });
      }
    }
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const declared = req.get('content-type')?.split(';')[0]?.trim();
    assertAllowedDocument(declared, bytes.length);
    if (!looksLikeDeclaredType(bytes, declared)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'The file is not the type it claims to be.', {
        field: 'document',
        declared,
      });
    }
    const allowedTypes = (await import('./verification.service.js')).requiredDocumentsFor(request.role);
    if (!allowedTypes.includes(type as never)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That document type is not asked for in this role.', {
        field: 'type',
        allowed: allowedTypes,
      });
    }
    /* A picture is rewritten before it is kept: an ID photo off a phone carries
       the place it was taken, and this table is the last place that should hold
       it. A PDF has no pixels to rewrite and is stored as it arrived. */
    let stored = bytes;
    let storedType = declared;
    if (isImageType(declared)) {
      try {
        const clean = await reencodeImage(bytes);
        stored = clean.bytes;
        storedType = clean.mimeType;
      } catch (error) {
        throw new HttpError(422, 'VALIDATION_ERROR', 'That document could not be read as a picture.', {
          field: 'document',
          reason: error instanceof ImageRejected ? error.reason : 'unreadable',
        });
      }
    }

    /* A per-account ceiling on uploads: twenty files and twenty-five megabytes
       a day. Without it, one account could fill the database with document
       bytes (review, 20 Dec 2026 — HIGH-SEC-15). */
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    /* The count and the write happen inside one locked transaction. Counting
       under the lock and then writing after it ended was a race: twenty-five
       parallel uploads all took the lock in turn, all read zero rows, and all
       wrote (review, 22 Dec 2026). The account's own row is the lock, so the
       tenth upload sees the nine before it. */
    const { document, previous } = await withAccountLock<{
      document: { id: string; type: string; mimeType: string; sizeBytes: number; status: string };
      previous: Array<{ id: string; fileKey: string }>;
    }>(
      prisma,
      userId,
      async (tx) => {
        const db = tx as unknown as typeof prisma;
        const used = await db.verificationDocument.aggregate({
          where: { verificationRequest: { userId }, uploadedAt: { gte: dayAgo } },
          _count: { _all: true },
          _sum: { sizeBytes: true },
        });
        const filesToday = used._count._all;
        const bytesToday = used._sum.sizeBytes ?? 0;
        if (filesToday >= UPLOADS_PER_DAY) {
          throw new HttpError(429, 'RATE_LIMITED', 'That is too many documents in one day.', {
            field: 'document',
            limit: UPLOADS_PER_DAY,
            used: filesToday,
          });
        }
        if (bytesToday + stored.length > UPLOAD_BYTES_PER_DAY) {
          throw new HttpError(429, 'RATE_LIMITED', 'That is too much uploaded in one day.', {
            field: 'document',
            limitBytes: UPLOAD_BYTES_PER_DAY,
            usedBytes: bytesToday,
          });
        }
        // A new upload of the same type supersedes the previous one rather than
        // piling up: the admin sees one current document per type.
        const superseded = await db.verificationDocument.findMany({
          where: { verificationRequestId: request.id, type: type as never, status: { in: ['UPLOADED', 'REJECTED'] } },
        });
        const created = await db.verificationDocument.create({
          data: {
            verificationRequestId: request.id,
            type: type as never,
            fileKey: newFileKey(storedType),
            data: new Uint8Array(stored),
            mimeType: storedType,
            sizeBytes: stored.length,
            status: 'UPLOADED',
            /* The fingerprint travels with the file so the same picture under a
               second account is found without reading every document again. */
            contentHash: contentHash(stored),
          },
        });
        /* Superseding has to remove the old bytes, not just relabel the row: the
           bytes live in the row itself, so the row keeps its place in the
           history with the data cleared (review, 20 Dec 2026 — CRITICAL-SEC-16). */
        for (const old of superseded) {
          await db.verificationDocument.update({
            where: { id: old.id },
            data: { status: 'SUPERSEDED', data: null, sizeBytes: 0 },
          });
        }
        if (request.status === 'VERIFIED') {
          await db.verificationRequest.update({
            where: { id: request.id },
            data: { status: 'PENDING_REVIEW', decidedAt: null },
          });
        }
        return { document: created, previous: superseded };
      },
    );
    for (const old of previous) await deleteDocument(old.fileKey);
    /* The assistant reads the file after the upload has answered: a slow model
       must never make the upload feel slow, and its verdict is advice the admin
       sees, never a decision (owner, 25 Dec 2026). */
    void reviewUploadedDocument(prisma, document.id).catch((error: unknown) => {
      logger.warn('document_review_skipped', { error: error instanceof Error ? error.message : String(error) });
    });
    sendData(
      res,
      {
        document: {
          id: document.id,
          type: document.type,
          mimeType: document.mimeType,
          sizeBytes: document.sizeBytes,
          status: document.status,
        },
      },
      201,
    );
  }),
);

verificationRouter.post(
  '/requests/:requestId/submit',
  requireAuth,
  asyncHandler(async (req, res) => {
    const request = await submitRequest(requireUserId(req.auth?.userId), String(req.params.requestId));
    sendData(res, { request: toSummary(request) });
  }),
);

// Documents are read through this route only, and only by the owner or an admin.
verificationRouter.get(
  '/documents/:documentId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req.auth?.userId);
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const documentId = String(req.params.documentId);
    const document = await prisma.verificationDocument.findUnique({
      where: { id: documentId },
    });
    if (!document) throw HttpError.notFound('That document does not exist.');
    const request = await prisma.verificationRequest.findUnique({
      where: { id: document.verificationRequestId },
      select: { userId: true },
    });
    const isOwner = request?.userId === userId;
    const isAdmin = req.auth!.role === 'ADMIN';
    if (!isOwner && !isAdmin) throw new HttpError(403, 'FORBIDDEN', 'That document is not yours.');
    /* A superseded document is history: it is never served again, to anyone. */
    if (document.status === 'SUPERSEDED') {
      throw HttpError.notFound('That document is no longer on file.');
    }
    const bytes = document.data ?? (await readDocument(document.fileKey));
    if (!bytes || bytes.length === 0) {
      /* The row is there and the file is not: that is not "not found", it is a
         document nobody can read. It says so, with a code the desk can act on
         instead of a silent 404 (owner, 25 Dec 2026). */
      throw new HttpError(410, 'DOCUMENT_UNAVAILABLE', 'This document has no file on the server. Ask the applicant to upload it again.');
    }
    res.setHeader('Content-Type', document.mimeType);
    /* An image can render; anything else is a file to download. A PDF drawn
       inline is a document from our own origin executing in a browser tab
       (review, 22 Dec 2026). */
    const renders = document.mimeType.startsWith('image/');
    res.setHeader('Content-Disposition', renders ? 'inline' : 'attachment');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(bytes);
  }),
);

export const adminVerificationRouter = Router();

adminVerificationRouter.use(requireAuth, requireRole('ADMIN'));

adminVerificationRouter.get(
  '/verifications',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const where = status ? { status: status as never } : {};
    const rows = await prisma.verificationRequest.findMany({
      where,
      orderBy: [{ submittedAt: 'asc' }],
      take: 100,
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, role: true } },
        documents: { select: { id: true, type: true, status: true, mimeType: true, sizeBytes: true, aiVerdict: true, aiReason: true, aiProblems: true } },
      },
    });
    sendData(res, {
      queue: rows.map((row) => ({
        id: row.id,
        status: row.status,
        role: row.role,
        submittedAt: row.submittedAt.toISOString(),
        decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
        decisionReason: row.decisionReason,
        applicant: row.user,
        documents: row.documents,
        waitingOn: row.status === 'PENDING_REVIEW' ? 'ADMIN' : row.status === 'ADDITIONAL_DOCUMENTS_REQUIRED' ? 'APPLICANT' : null,
      })),
    });
  }),
);

/* A car added after the driver was verified stays in review, and until now
   nothing could take it out: the desk approved the man, not the car he bought
   last week. This is the queue and the decision for the car itself. */
adminVerificationRouter.get(
  '/vehicles',
  asyncHandler(async (req, res) => {
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const status = typeof req.query.status === 'string' ? req.query.status : 'PENDING_REVIEW';
    const rows = await prisma.vehicle.findMany({
      where: { status: status as never },
      orderBy: [{ createdAt: 'asc' }],
      take: 100,
      include: {
        driverProfile: {
          include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
        },
      },
    });
    sendData(res, {
      vehicles: rows.map((row) => ({
        id: row.id,
        status: row.status,
        make: row.make,
        model: row.model,
        year: row.year,
        plateNumber: row.plateNumber,
        color: row.color,
        seats: row.seats,
        createdAt: row.createdAt.toISOString(),
        driver: row.driverProfile.user,
        driverVerified: row.driverProfile.id ? true : false,
      })),
    });
  }),
);

adminVerificationRouter.post(
  '/vehicles/:vehicleId/decision',
  asyncHandler(async (req, res) => {
    const body = z
      .object({ decision: z.enum(['APPROVE', 'REJECT']), reason: z.string().trim().max(500).optional() })
      .safeParse(req.body);
    if (!body.success) throw HttpError.validation(body.error.issues);
    if (body.data.decision === 'REJECT' && !body.data.reason) {
      throw HttpError.validation([{ path: ['reason'], message: 'Say why the car was refused.' }]);
    }
    const prisma = getPrisma();
    if (!prisma) throw HttpError.databaseNotConfigured();
    const actorId = requireUserId(req.auth?.userId);
    const vehicle = await prisma.vehicle.findUnique({ where: { id: String(req.params.vehicleId) } });
    if (!vehicle) throw HttpError.notFound('That car does not exist.');
    if (vehicle.status !== 'PENDING_REVIEW') {
      throw new HttpError(409, 'CONFLICT', 'That car is not waiting for review.', { status: vehicle.status });
    }
    const status = body.data.decision === 'APPROVE' ? 'VERIFIED' : 'REJECTED';
    const [updated] = await prisma.$transaction([
      prisma.vehicle.update({ where: { id: vehicle.id }, data: { status } }),
      prisma.auditLog.create({
        data: {
          actorId,
          action: body.data.decision === 'APPROVE' ? 'VEHICLE_APPROVED' : 'VEHICLE_REJECTED',
          entityType: 'Vehicle',
          entityId: vehicle.id,
          before: { status: vehicle.status },
          after: { status, reason: body.data.reason ?? null },
          ipAddress: req.ip ?? null,
          userAgent: req.get('user-agent') ?? null,
        },
      }),
    ]);
    sendData(res, { vehicle: { id: updated.id, status: updated.status } });
  }),
);

adminVerificationRouter.post(
  '/verifications/:requestId/decision',
  requireMfa,
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_DOCUMENTS']),
        reason: z.string().trim().max(500).optional(),
        notes: z.string().trim().max(2000).optional(),
      })
      .safeParse(req.body);
    if (!body.success) throw HttpError.validation(body.error.issues);
    const updated = await decide(
      requireUserId(req.auth?.userId),
      String(req.params.requestId),
      body.data.decision,
      body.data.reason ?? null,
      body.data.notes ?? null,
    );
    sendData(res, { request: toSummary(updated) });
  }),
);
