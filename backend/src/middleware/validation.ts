import { z } from 'zod';

import { config } from '../config';
import { logger } from '../logger';
import { errorEnvelope } from '../lib/response-envelope';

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
        if (err instanceof z.ZodError) {
          const errors: ValidationError[] = err.issues.map((issue) => ({
            field: issue.path.join('.') || 'unknown',
            message: issue.message,
          }));

          logger.warn('[validation] Schema validation failed', {
            errors,
            endpoint: req.path,
            environment: config.nodeEnv,
          });

          return res.status(400).json(
            errorEnvelope('VALIDATION_ERROR', 'Invalid input', { errors })
          );
        }

        logger.error('[validation] Unexpected validation error', { error: err });
        return res.status(500).json(
          errorEnvelope('INTERNAL_ERROR', 'Internal Server Error')
        );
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
        if (err instanceof z.ZodError) {
          const errors: ValidationError[] = err.issues.map((issue) => ({
            field: issue.path.join('.') || 'body',
            message: issue.message,
          }));

          logger.warn('[validation] Body validation failed', {
            errors,
            endpoint: req.path,
            environment: config.nodeEnv,
          });

          return res.status(400).json(
            errorEnvelope('VALIDATION_ERROR', 'Invalid request body', { errors })
          );
        }

        logger.error('[validation] Unexpected validation error', { error: err });
        return res.status(500).json(
          errorEnvelope('INTERNAL_ERROR', 'Internal Server Error')
        );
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
        if (err instanceof z.ZodError) {
          const errors: ValidationError[] = err.issues.map((issue) => ({
            field: issue.path.join('.') || 'query',
            message: issue.message,
          }));

          logger.warn('[validation] Query validation failed', {
            errors,
            endpoint: req.path,
            environment: config.nodeEnv,
          });

          return res.status(400).json(
            errorEnvelope('VALIDATION_ERROR', 'Invalid query parameters', { errors })
          );
        }

        logger.error('[validation] Unexpected validation error', { error: err });
        return res.status(500).json(
          errorEnvelope('INTERNAL_ERROR', 'Internal Server Error')
        );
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
        if (err instanceof z.ZodError) {
          const errors: ValidationError[] = err.issues.map((issue) => ({
            field: issue.path.join('.') || 'params',
            message: issue.message,
          }));

          logger.warn('[validation] Params validation failed', {
            errors,
            endpoint: req.path,
            environment: config.nodeEnv,
          });

          return res.status(400).json(
            errorEnvelope('VALIDATION_ERROR', 'Invalid path parameters', { errors })
          );
        }

        logger.error('[validation] Unexpected validation error', { error: err });
        return res.status(500).json(
          errorEnvelope('INTERNAL_ERROR', 'Internal Server Error')
        );
      }
    };
  }
}
