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

export const api = {
  publicHome: () => catalogRequest<PublicHome>('/public/home'),
};
