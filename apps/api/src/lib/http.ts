import type { NextFunction, Request, Response } from 'express';
import type { ApiError, ApiErrorCode } from '@sahl/shared';

/** An error that already knows its HTTP status and its public shape. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static notFound(message = 'Not found'): HttpError {
    return new HttpError(404, 'NOT_FOUND', message);
  }

  static validation(details: unknown, message = 'Invalid request'): HttpError {
    return new HttpError(422, 'VALIDATION_ERROR', message, details);
  }

  static databaseNotConfigured(): HttpError {
    return new HttpError(
      503,
      'DATABASE_NOT_CONFIGURED',
      'This environment has no database connection configured.',
    );
  }

  static databaseUnavailable(): HttpError {
    return new HttpError(503, 'DATABASE_UNAVAILABLE', 'The database is not reachable right now.');
  }
}

export function requestIdOf(res: Response): string {
  return String(res.locals.requestId ?? 'unknown');
}

export function sendData<T>(res: Response, data: T, status = 200): void {
  res.status(status).json({ ok: true, data });
}

export function sendError(res: Response, error: ApiError): void {
  const status = statusForCode(error.code);
  res.status(status).json({ ok: false, error });
}

function statusForCode(code: ApiErrorCode): number {
  switch (code) {
    case 'VALIDATION_ERROR':
      return 422;
    case 'UNAUTHORIZED':
      return 401;
    case 'FORBIDDEN':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'CONFLICT':
      return 409;
    case 'VERIFICATION_REQUIRED':
      return 403;
    case 'PAYLOAD_TOO_LARGE':
      return 413;
    case 'RATE_LIMITED':
      return 429;
    case 'PHOTO_REQUIRED':
      return 409;
    case 'DATABASE_NOT_CONFIGURED':
    case 'VERIFICATION_PENDING':
    case 'PROFILE_PHOTO_MISSING':
    case 'MFA_REQUIRED':
      return 403;
    case 'MFA_CODE_INVALID':
      return 401;
    case 'DATABASE_UNAVAILABLE':
      return 503;
    default:
      return 500;
  }
}

export type AsyncHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<unknown> | unknown;

/** Express 5 forwards rejected promises, but wrapping keeps intent explicit. */
export function asyncHandler(handler: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void Promise.resolve(handler(req, res, next)).catch(next);
  };
}
