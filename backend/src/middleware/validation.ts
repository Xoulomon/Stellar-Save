import { z } from 'zod';

import { logger } from '../logger';
import { AppError, ErrorCode } from './errors';

import type { Request, Response, NextFunction } from 'express';
import type { ZodSchema } from 'zod';


export interface AuthenticatedRequest extends Request {
  user?: Record<string, unknown>;
}

export interface ValidationError {
  field: string;
  message: string;
}

function toValidationErrors(err: z.ZodError, fallbackField: string): ValidationError[] {
  return err.issues.map((issue) => ({
    field: issue.path.join('.') || fallbackField,
    message: issue.message,
  }));
}

function handleValidationError(
  err: unknown,
  req: AuthenticatedRequest,
  next: NextFunction,
  context: string,
  fallbackField: string,
): void {
  if (err instanceof z.ZodError) {
    const details = toValidationErrors(err, fallbackField);

    logger.warn(`[validation] ${context} validation failed`, {
      errors: details,
      endpoint: req.path,
    });

    next(
      new AppError('Validation Error', {
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
        details,
      }),
    );
    return;
  }

  logger.error('[validation] Unexpected validation error', { error: err });
  next(err);
}

export class ValidationMiddleware {
  static validate(schema: ZodSchema) {
    return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
      try {
        const data = { ...req.body, ...req.params, ...req.query };
        const validated = schema.parse(data);
        req.body = validated;
        next();
      } catch (err) {
        handleValidationError(err, req, next, 'Schema', 'unknown');
      }
    };
  }

  static validateBody(schema: ZodSchema) {
    return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
      try {
        const validated = schema.parse(req.body);
        req.body = validated;
        next();
      } catch (err) {
        handleValidationError(err, req, next, 'Body', 'body');
      }
    };
  }

  static validateQuery(schema: ZodSchema) {
    return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
      try {
        const validated = schema.parse(req.query);
        req.query = validated;
        next();
      } catch (err) {
        handleValidationError(err, req, next, 'Query', 'query');
      }
    };
  }

  static validateParams(schema: ZodSchema) {
    return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
      try {
        const validated = schema.parse(req.params);
        req.params = validated;
        next();
      } catch (err) {
        handleValidationError(err, req, next, 'Params', 'params');
      }
    };
  }
}
