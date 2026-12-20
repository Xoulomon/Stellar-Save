import { randomUUID } from 'crypto';

import { AppError, statusCodeOf, toEnvelope } from './errors';
import { logger } from './logger';
import { attachCorrelationId, getCorrelationId } from './requestContext';
import { config } from '../config';

import type { Request, Response, NextFunction } from 'express';

const CORRELATION_HEADER = 'x-correlation-id';
const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Resolves the correlation ID for the current request.
 *
 * Prefers the ID already established in the consolidated request context
 * (set by the request-context middleware). Only when no context exists do we
 * generate a fresh ID, and in that case we attach it so downstream consumers
 * observe the same value.
 */
function resolveCorrelationId(req: Request, res: Response): string {
  const existing = getCorrelationId(req) || attachCorrelationId(req, res);
  if (existing) {
    return existing;
  }
  const generated = randomUUID();
  attachCorrelationId(req, res, generated);
  return generated;
}

function applyCorrelationHeaders(res: Response, correlationId: string): void {
  res.setHeader(CORRELATION_HEADER, correlationId);
  res.setHeader(REQUEST_ID_HEADER, correlationId);
}

export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const correlationId = resolveCorrelationId(req, res);
  applyCorrelationHeaders(res, correlationId);
  const envelope = toEnvelope(err, correlationId);
  const statusCode = statusCodeOf(err);

  if (!(err instanceof AppError) || statusCode >= 500) {
    logger.error('Unhandled request error', {
      correlationId,
      method: req.method,
      path: req.path,
      statusCode,
      code: envelope.code,
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    });
  }

  res.status(statusCode).json({ error: envelope });
}

export function notFoundMiddleware(req: Request, res: Response): void {
  const correlationId = resolveCorrelationId(req, res);
  applyCorrelationHeaders(res, correlationId);
  res.status(404).json({
    error: toEnvelope(
      new AppError('NOT_FOUND', `Route ${req.method} ${req.path} not found`, 404),
      correlationId
    ),
  });
}