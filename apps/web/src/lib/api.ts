import type { ApiError, ApiResult, PublicHome } from '@sahl/shared';

/**
 * One place that talks to the API. It never falls back to bundled sample data:
 * a failure is a failure, and the UI shows its error state.
 */
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

export class ApiRequestError extends Error {
  readonly code: ApiError['code'] | 'NETWORK';
  readonly status: number;
  readonly requestId?: string;

  constructor(code: ApiError['code'] | 'NETWORK', message: string, status = 0, requestId?: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

export async function catalogRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      credentials: 'include',
      headers: { accept: 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiRequestError('NETWORK', 'The API is not reachable.');
  }

  let body: ApiResult<T> | null = null;
  try {
    body = (await response.json()) as ApiResult<T>;
  } catch {
    body = null;
  }

  if (!response.ok || !body || body.ok === false) {
    const error = body && body.ok === false ? body.error : null;
    throw new ApiRequestError(
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? `Request failed with status ${response.status}`,
      response.status,
      error?.requestId,
    );
  }

  return body.data;
}

export type VerificationDocumentView = {
  id: string;
  type: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  reviewNote: string | null;
  uploadedAt: string;
};

export type VerificationRequestView = {
  id: string;
  role: string;
  status: string;
  submittedAt: string;
  decidedAt: string | null;
  decisionReason: string | null;
  required: string[];
  documents: VerificationDocumentView[];
};

export type AdminQueueRow = {
  id: string;
  status: string;
  role: string;
  submittedAt: string;
  waitingOn: 'ADMIN' | 'APPLICANT' | null;
  applicant: { id: string; fullName: string; email: string; phone: string; role: string };
  documents: Array<{ id: string; type: string; status: string; mimeType: string; sizeBytes: number }>;
};

export const api = {
  publicHome: () => catalogRequest<PublicHome>('/public/home'),

  verificationMine: () =>
    catalogRequest<{ request: VerificationRequestView | null; verifiable: boolean }>('/verification/mine'),

  openVerification: () =>
    catalogRequest<{ request: VerificationRequestView }>('/verification/requests', { method: 'POST' }),

  uploadVerificationDocument: (requestId: string, type: string, file: File) =>
    catalogRequest<{ document: VerificationDocumentView }>(
      `/verification/requests/${requestId}/documents/${type}`,
      {
        method: 'PUT',
        headers: { 'content-type': file.type },
        body: file,
      },
    ),

  submitVerification: (requestId: string) =>
    catalogRequest<{ request: VerificationRequestView }>(`/verification/requests/${requestId}/submit`, {
      method: 'POST',
    }),

  documentUrl: (documentId: string) => `${BASE_URL}/verification/documents/${documentId}`,

  adminQueue: (status = 'PENDING_REVIEW') =>
    catalogRequest<{ queue: AdminQueueRow[] }>(`/admin/verifications?status=${encodeURIComponent(status)}`),

  adminDecision: (
    requestId: string,
    body: { decision: 'APPROVE' | 'REJECT' | 'REQUEST_DOCUMENTS'; reason?: string; notes?: string },
  ) =>
    catalogRequest<{ request: VerificationRequestView }>(`/admin/verifications/${requestId}/decision`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
};
