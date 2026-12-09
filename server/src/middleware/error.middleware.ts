import type { ErrorRequestHandler } from 'express';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

interface AppError extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
  code?: string;
}

const STATUS_CODE_MAP: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'TOO_MANY_REQUESTS',
  500: 'INTERNAL_SERVER_ERROR',
  503: 'SERVICE_UNAVAILABLE',
};

const isMalformedJsonError = (error: AppError): boolean =>
  error instanceof SyntaxError && error.type === 'entity.parse.failed';

const resolveErrorResponse = (
  error: AppError,
): { statusCode: number; code: string; message: string } => {
  if (isMalformedJsonError(error)) {
    return { statusCode: 400, code: 'INVALID_JSON', message: 'Malformed JSON payload' };
  }

  if (error.type === 'entity.too.large') {
    return {
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload is too large',
    };
  }

  const candidateStatus = error.statusCode ?? error.status;

  if (typeof candidateStatus === 'number' && candidateStatus >= 400 && candidateStatus <= 599) {
    const code =
      typeof error.code === 'string' && error.code.length > 0
        ? error.code.toUpperCase()
        : (STATUS_CODE_MAP[candidateStatus] ?? 'REQUEST_ERROR');

    return {
      statusCode: candidateStatus,
      code,
      // Client errors may safely reuse the message; server errors stay generic.
      message:
        candidateStatus < 500 && error.message.length > 0 ? error.message : 'Internal server error',
    };
  }

  return {
    statusCode: 500,
    code: 'INTERNAL_SERVER_ERROR',
    message: 'Internal server error',
  };
};

/**
 * Centralized error handler. Registered last so every route and middleware can
 * rely on the same JSON error shape:
 *
 * { "error": { "code": string, "message": string, "statusCode": number } }
 */
export const errorHandler: ErrorRequestHandler = (error: AppError, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const { statusCode, code, message } = resolveErrorResponse(error);

  if (statusCode >= 500) {
    // Stack traces are logged, never returned in the HTTP response.
    logger.error(`Unhandled error while processing ${req.method} ${req.path}`, { error });
  } else if (env.NODE_ENV === 'development') {
    logger.debug(`Request error while processing ${req.method} ${req.path}`, {
      code,
      statusCode,
    });
  }

  res.status(statusCode).json({
    error: {
      code,
      message,
      statusCode,
    },
  });
};
