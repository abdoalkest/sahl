import express, { Router } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../db/prisma.js';
import { asyncHandler, HttpError, sendData } from '../../lib/http.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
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
    const role = req.auth!.role;
    if (!VERIFIABLE_ROLES.includes(role)) {
      sendData(res, { request: null, verifiable: false });
      return;
    }
    const request = await currentRequest(userId, role);
    sendData(res, { request: request ? toSummary(request) : null, verifiable: true });
  }),
);

verificationRouter.post(
  '/requests',
  requireAuth,
  asyncHandler(async (req, res) => {
    const request = await openRequest(requireUserId(req.auth?.userId), req.auth!.role);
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
    if (!['NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS_REQUIRED'].includes(request.status)) {
      throw new HttpError(409, 'CONFLICT', 'This request is closed to new documents.', {
        status: request.status,
      });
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
    /* A per-account ceiling on uploads: twenty files and twenty-five megabytes
       a day. Without it, one account could fill the database with document
       bytes (review, 20 Dec 2026 — HIGH-SEC-15). */
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const used = await prisma.verificationDocument.aggregate({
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
    if (bytesToday + bytes.length > UPLOAD_BYTES_PER_DAY) {
      throw new HttpError(429, 'RATE_LIMITED', 'That is too much uploaded in one day.', {
        field: 'document',
        limitBytes: UPLOAD_BYTES_PER_DAY,
        usedBytes: bytesToday,
      });
    }
    const allowedTypes = (await import('./verification.service.js')).requiredDocumentsFor(request.role);
    if (!allowedTypes.includes(type as never)) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That document type is not asked for in this role.', {
        field: 'type',
        allowed: allowedTypes,
      });
    }
    // A new upload of the same type supersedes the previous one rather than
    // piling up: the admin sees one current document per type.
    const previous = await prisma.verificationDocument.findMany({
      where: { verificationRequestId: request.id, type: type as never, status: { in: ['UPLOADED', 'REJECTED'] } },
    });
    const document = await prisma.verificationDocument.create({
      data: {
        verificationRequestId: request.id,
        type: type as never,
        fileKey: newFileKey(declared),
        data: new Uint8Array(bytes),
        mimeType: declared,
        sizeBytes: bytes.length,
        status: 'UPLOADED',
      },
    });
    /* Superseding has to remove the old bytes, not just relabel the row: the
       bytes live in the row itself, so the row keeps its place in the history
       with the data cleared (review, 20 Dec 2026 — CRITICAL-SEC-16). */
    for (const old of previous) {
      await prisma.verificationDocument.update({
        where: { id: old.id },
        data: { status: 'SUPERSEDED', data: null, sizeBytes: 0 },
      });
      await deleteDocument(old.fileKey);
    }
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
    if (!bytes || bytes.length === 0) throw HttpError.notFound('That document is no longer on file.');
    res.setHeader('Content-Type', document.mimeType);
    res.setHeader('Content-Disposition', 'inline');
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
        documents: { select: { id: true, type: true, status: true, mimeType: true, sizeBytes: true } },
      },
    });
    sendData(res, {
      queue: rows.map((row) => ({
        id: row.id,
        status: row.status,
        role: row.role,
        submittedAt: row.submittedAt.toISOString(),
        applicant: row.user,
        documents: row.documents,
        waitingOn: row.status === 'PENDING_REVIEW' ? 'ADMIN' : row.status === 'ADDITIONAL_DOCUMENTS_REQUIRED' ? 'APPLICANT' : null,
      })),
    });
  }),
);

adminVerificationRouter.post(
  '/verifications/:requestId/decision',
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
