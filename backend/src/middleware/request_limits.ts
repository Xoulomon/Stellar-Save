import express from 'express';

import type { NextFunction, Request, RequestHandler, Response } from 'express';

export interface PayloadTooLargeError extends Error {
  type?: string;
  status?: number;
  statusCode?: number;
}

/**
 * Create a per-route timeout middleware.
 *
 * The timer is cleared when the response finishes or the connection closes so
 * completed requests never emit a late timeout response.
 */
export function requestTimeoutMiddleware(timeoutMs: number): RequestHandler {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError('Request timeout must be a positive number');
  }

  return (_req: Request, res: Response, next: NextFunction): void => {
    const timer = setTimeout(() => {
      if (res.headersSent) {
        res.end();
        return;
      }

      res.status(504).json({
        error: {
          code: 'REQUEST_TIMEOUT',
          message: 'Request timed out',
        },
      });
    }, timeoutMs);

    const clearRequestTimer = () => clearTimeout(timer);
    res.once('finish', clearRequestTimer);
    res.once('close', clearRequestTimer);
    next();
  };
}

/**
 * Body parsers shared by every route. Both JSON and URL-encoded payloads are
 * bounded by the same configured limit.
 */
export function requestBodyLimitMiddleware(limit: string): RequestHandler[] {
  return [
    express.json({ limit }),
    express.urlencoded({ limit, extended: true }),
  ];
}

/**
 * Convert body-parser size errors into a stable 413 response instead of
 * allowing the central error handler to turn them into a 500.
 */
export function requestLimitErrorMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (typeof err !== 'object' || err === null) {
    next(err);
    return;
  }

  const payloadError = err as PayloadTooLargeError;
  const isTooLarge =
    payloadError.type === 'entity.too.large' ||
    payloadError.status === 413 ||
    payloadError.statusCode === 413;

  if (!isTooLarge) {
    next(err);
    return;
  }

  res.status(413).json({
    error: {
      code: 'REQUEST_TOO_LARGE',
      message: 'Request body exceeds the maximum allowed size',
    },
  });
}
