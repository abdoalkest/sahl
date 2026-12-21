import type { Role, VerificationDocumentType } from '@prisma/client';
import { getPrisma } from '../../db/prisma.js';
import { HttpError } from '../../lib/http.js';

/** The documents a role must provide before its work can be published. */
export const REQUIRED_DOCUMENTS: Record<string, VerificationDocumentType[]> = {
  DRIVER: ['NATIONAL_ID_FRONT', 'DRIVING_LICENSE', 'VEHICLE_REGISTRATION'],
  PROPERTY_OWNER: ['NATIONAL_ID_FRONT', 'PROPERTY_DEED'],
  RESTAURANT_OWNER: ['COMMERCIAL_REGISTER', 'TAX_CARD'],
};

export const VERIFIABLE_ROLES: Role[] = ['DRIVER', 'PROPERTY_OWNER', 'RESTAURANT_OWNER'];

export function requiredDocumentsFor(role: Role): VerificationDocumentType[] {
  return REQUIRED_DOCUMENTS[role] ?? [];
}

function prisma() {
  const client = getPrisma();
  if (!client) throw HttpError.databaseNotConfigured();
  return client;
}

export type VerificationSummary = {
  id: string;
  role: Role;
  status: string;
  submittedAt: string;
  decidedAt: string | null;
  decisionReason: string | null;
  required: VerificationDocumentType[];
  documents: Array<{
    id: string;
    type: string;
    mimeType: string;
    sizeBytes: number;
    status: string;
    reviewNote: string | null;
    uploadedAt: string;
  }>;
};

/** The request an admin would act on: the newest one for that user and role. */
export async function currentRequest(userId: string, role: Role) {
  return prisma().verificationRequest.findFirst({
    where: { userId, role },
    orderBy: { createdAt: 'desc' },
    include: { documents: { orderBy: { uploadedAt: 'desc' } } },
  });
}

export function toSummary(
  request: NonNullable<Awaited<ReturnType<typeof currentRequest>>>,
): VerificationSummary {
  return {
    id: request.id,
    role: request.role,
    status: request.status,
    submittedAt: request.submittedAt.toISOString(),
    decidedAt: request.decidedAt?.toISOString() ?? null,
    decisionReason: request.decisionReason,
    required: requiredDocumentsFor(request.role),
    documents: request.documents.map((document) => ({
      id: document.id,
      type: document.type,
      mimeType: document.mimeType,
      sizeBytes: document.sizeBytes,
      status: document.status,
      reviewNote: document.reviewNote,
      uploadedAt: document.uploadedAt.toISOString(),
    })),
  };
}

/** Opens a new request, or returns the one that is still in play. */
export async function openRequest(userId: string, role: Role) {
  if (!VERIFIABLE_ROLES.includes(role)) {
    throw new HttpError(403, 'FORBIDDEN', 'This role is not verified by document review.');
  }
  const existing = await currentRequest(userId, role);
  if (existing && ['NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS_REQUIRED'].includes(existing.status)) {
    return existing;
  }
  if (existing && ['PENDING_REVIEW', 'UNDER_REVIEW'].includes(existing.status)) {
    throw new HttpError(409, 'CONFLICT', 'A request is already waiting for review.', {
      status: existing.status,
    });
  }
  /* Already verified: there is nothing to open. A second, empty request would
     become the newest one and quietly take the provider off the site. */
  if (existing && existing.status === 'VERIFIED') {
    return existing;
  }
  return prisma().verificationRequest.create({
    data: { userId, role, status: 'NOT_SUBMITTED' },
    include: { documents: true },
  });
}

export async function submitRequest(userId: string, requestId: string) {
  const client = prisma();
  const request = await client.verificationRequest.findFirst({
    where: { id: requestId, userId },
    include: { documents: true },
  });
  if (!request) throw HttpError.notFound('That request does not exist.');
  if (!['NOT_SUBMITTED', 'ADDITIONAL_DOCUMENTS_REQUIRED'].includes(request.status)) {
    throw new HttpError(409, 'CONFLICT', 'This request cannot be submitted again.', {
      status: request.status,
    });
  }
  const present = new Set(
    request.documents.filter((d) => ['UPLOADED', 'ACCEPTED'].includes(d.status)).map((d) => d.type),
  );
  const missing = requiredDocumentsFor(request.role).filter((type) => !present.has(type));
  if (missing.length > 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Some required documents are missing.', { missing });
  }
  return client.verificationRequest.update({
    where: { id: request.id },
    data: { status: 'PENDING_REVIEW', submittedAt: new Date() },
    include: { documents: true },
  });
}

export async function decide(
  adminId: string,
  requestId: string,
  decision: 'APPROVE' | 'REJECT' | 'REQUEST_DOCUMENTS',
  reason: string | null,
  notes: string | null,
) {
  const client = prisma();
  const request = await client.verificationRequest.findUnique({ where: { id: requestId } });
  if (!request) throw HttpError.notFound('That request does not exist.');
  if (!['PENDING_REVIEW', 'UNDER_REVIEW'].includes(request.status)) {
    throw new HttpError(409, 'CONFLICT', 'Only a request under review can be decided.', {
      status: request.status,
    });
  }
  if (decision !== 'APPROVE' && !reason) {
    throw HttpError.validation([{ path: ['reason'], message: 'A reason is required for this decision.' }]);
  }
  const status =
    decision === 'APPROVE' ? 'VERIFIED' : decision === 'REJECT' ? 'REJECTED' : 'ADDITIONAL_DOCUMENTS_REQUIRED';
  return client.$transaction(async (tx) => {
    const updated = await tx.verificationRequest.update({
      where: { id: request.id },
      data: {
        status,
        reviewedById: adminId,
        reviewedAt: new Date(),
        decidedAt: new Date(),
        decisionReason: reason,
        internalNotes: notes,
      },
      include: { documents: true },
    });
    /* One event for every decision, whatever the role and whatever the
       outcome, so the audit trail reads the same way for a driver, a shop and a
       landlord (review, 20 Dec 2026 — ADMIN-01). The role-specific events below
       stay: they say what the decision did to the car or the shop. */
    await tx.auditLog.create({
      data: {
        actorId: adminId,
        action: 'VERIFICATION_DECIDED',
        entityType: 'VerificationRequest',
        entityId: request.id,
        before: { status: request.status },
        after: {
          status,
          decision,
          role: request.role,
          userId: request.userId,
          reason,
        },
      },
    });
    if (decision === 'APPROVE') {
      await tx.verificationDocument.updateMany({
        where: { verificationRequestId: request.id, status: 'UPLOADED' },
        data: { status: 'ACCEPTED', reviewedAt: new Date() },
      });
    }
    /* An approval that leaves the shop or the car behind is not an approval:
       the public pages read the shop's own state, not the request's. */
    if (decision === 'APPROVE' && request.role === 'RESTAURANT_OWNER') {
      await tx.restaurant.updateMany({
        where: { ownerId: request.userId },
        data: { verificationStatus: 'VERIFIED', isActive: true, approvedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: 'RESTAURANT_ACTIVATED',
          entityType: 'Restaurant',
          entityId: request.userId,
          after: { verificationStatus: 'VERIFIED', isActive: true },
        },
      });
    }
    if (decision === 'APPROVE' && request.role === 'DRIVER') {
      await tx.vehicle.updateMany({
        where: { driverProfile: { userId: request.userId } },
        data: { status: 'VERIFIED' },
      });
      await tx.auditLog.create({
        data: {
          actorId: adminId,
          action: 'VEHICLE_VERIFIED',
          entityType: 'Vehicle',
          entityId: request.userId,
          after: { status: 'VERIFIED' },
        },
      });
    }
    /* A refusal or a suspension takes the shop off the site the same way. */
    if (decision === 'REJECT' && request.role === 'RESTAURANT_OWNER') {
      await tx.restaurant.updateMany({
        where: { ownerId: request.userId },
        data: { verificationStatus: 'REJECTED', isActive: false },
      });
    }
    if (decision === 'REJECT' && request.role === 'DRIVER') {
      await tx.vehicle.updateMany({
        where: { driverProfile: { userId: request.userId } },
        data: { status: 'REJECTED' },
      });
    }
    // Asking for another document does not throw away the ones already sent:
    // the applicant replaces what was asked for and the rest still counts.
    if (decision === 'REQUEST_DOCUMENTS') {
      await tx.verificationDocument.updateMany({
        where: { verificationRequestId: request.id, status: 'UPLOADED' },
        data: { reviewNote: reason },
      });
    }
    /* Read the request again inside the transaction: the documents were just
       changed, and the caller must not be handed the state from before. */
    return tx.verificationRequest.findUniqueOrThrow({
      where: { id: request.id },
      include: { documents: true },
    });
  });
}

/**
 * The one rule that keeps unverified work off the site. Every publish path
 * calls this, so a listing cannot go live because a client skipped a screen.
 */
export async function assertMayPublish(userId: string, role: Role): Promise<void> {
  if (!VERIFIABLE_ROLES.includes(role)) return;
  /* A provider is reached on the mobile they gave: no confirmed number, no
     publishing. The student side does not need it. */
  const account = await prisma().user.findUnique({ where: { id: userId }, select: { phoneVerifiedAt: true } });
  if (!account || account.phoneVerifiedAt === null) {
    throw new HttpError(403, 'PHONE_PENDING', 'Confirm your mobile number before publishing.', {
      status: 'PHONE_PENDING',
    });
  }
  const request = await currentRequest(userId, role);
  /* Publishing looks at the provider's standing, not at the newest row: a
     request opened for a second car must not un-verify a driver who was
     approved last month. A rejection or a suspension after that approval does
     take the standing away. */
  const verified = await prisma().verificationRequest.findFirst({
    where: { userId, role, status: 'VERIFIED' },
    orderBy: { decidedAt: 'desc' },
    select: { decidedAt: true },
  });
  /* A suspension is a decision that takes the standing away just as a rejection
     does. It only ever looked at REJECTED, so a suspended provider kept the right
     to publish and never saw why (review, 21 Dec 2026). */
  const lost = request !== null && (request.status === 'REJECTED' || request.status === 'SUSPENDED');
  const newer = request?.decidedAt && verified?.decidedAt ? verified.decidedAt > request.decidedAt : false;
  const standing = verified !== null && (!lost || newer);
  if (!standing) {
    throw new HttpError(403, 'VERIFICATION_REQUIRED', 'This account is not verified yet.', {
      status: request?.status ?? 'NOT_SUBMITTED',
    });
  }
}
