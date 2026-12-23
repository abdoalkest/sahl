import type { NextFunction, Request, Response } from 'express';
import type { ApiError } from '@sahl/shared';
import { HttpError, requestIdOf, sendError } from '../lib/http.js';
import { logger } from '../lib/logger.js';

export function notFoundHandler(req: Request, res: Response): void {
  sendError(res, {
    code: 'NOT_FOUND',
    message: `No route for ${req.method} ${req.path}`,
    requestId: requestIdOf(res),
  });
}

/**
 * One place turns anything thrown into the public error envelope. Internal
 * messages never leak: an unexpected error becomes a generic 500 with its id.
 */
export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = requestIdOf(res);

  if (error instanceof HttpError) {
    sendError(res, {
      code: error.code,
      message: error.message,
      requestId,
      ...(error.details === undefined ? {} : { details: error.details }),
    });
    return;
  }

  /* The body parser refuses a body over the limit before any route sees it, and
     it says so with its own error. That is the uploader's answer, not a fault. */
  const bodyTooLarge = error instanceof Error && (error as { type?: string }).type === 'entity.too.large';
  if (bodyTooLarge) {
    sendError(res, {
      code: 'PAYLOAD_TOO_LARGE',
      message: 'That file is larger than this upload accepts.',
      requestId,
    });
    return;
  }

  /* A body that is not JSON is the sender's mistake: 400 with a sentence, not a
     500 that blames the server and hides what to fix (review, 23 Dec 2026). */
  const badJson = error instanceof Error && ((error as { type?: string }).type === 'entity.parse.failed' || error instanceof SyntaxError);
  if (badJson) {
    sendError(res, {
      code: 'VALIDATION_ERROR',
      message: 'The body is not valid JSON.',
      requestId,
    });
    return;
  }

  const isValidation = error instanceof Error && error.name === 'ZodError';
  if (isValidation) {
    sendError(res, {
      code: 'VALIDATION_ERROR',
      message: 'Invalid request',
      requestId,
      details: (error as { issues?: unknown }).issues,
    });
    return;
  }

  logger.error('unhandled_error', {
    requestId,
    method: req.method,
    path: req.path,
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  });

  const body: ApiError = {
    code: 'INTERNAL_ERROR',
    message: 'Something went wrong on our side. Quote the request id if you report this.',
    requestId,
  };
  sendError(res, body);
}
