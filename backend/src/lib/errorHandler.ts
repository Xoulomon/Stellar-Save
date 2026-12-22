import { Request, Response, NextFunction } from 'express';
import { logger } from './logger';
import { config } from '../config';

/**
 * Compatibility layer for the legacy error handler.
 *
 * The canonical typed error classes and the central error middleware now live
 * in `backend/src/middleware`. This module only re-exports them so existing
 * imports keep working while there is a single error shape across the API.
 */
export {
  AppError,
  BadRequestError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  ValidationError,
  InternalServerError,
  normalizeError,
  errorHandler,
  notFoundHandler,
} from '../middleware/errorHandler';

export type { ErrorResponseBody } from '../middleware/errorHandler';

export { errorHandler as default } from '../middleware/errorHandler';
