import { Router } from 'express';

import {
  screenTransaction,
  flagTransaction,
  getFlaggedTransactions,
  reviewFlag,
  getAuditLog,
} from '../aml_service';
import { adminAuthMiddleware, jwtAuthMiddleware } from '../modules/auth/auth_middleware';
import { AppError } from '../lib/errors';
import { parseOffsetParams, paginateArray } from '../lib/pagination';
import { runInTransaction } from '../lib/transaction';
import { cacheService } from '../cacheMiddleware';
import { rateLimiter } from '../rate_limiter';
import {
  createEnvelope,
  createEnvelopeWithPagination,
  errorEnvelope,
  createEmptyEnvelope,
} from '../lib/response-envelope';

import type { AuthenticatedRequest } from '../modules/auth/auth_middleware';
import type { Response, NextFunction } from 'express';

export function createComplianceRouter(): Router {
  const router = Router();

  // POST /compliance/screen
  router.post(
    '/screen',
    jwtAuthMiddleware,
    rateLimiter,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      const { address, txHash, amount } = req.body as {
        address: string;
        txHash: string;
        amount: number;
      };
      if (!address || !txHash || amount == null) {
        return next(
          new AppError('MISSING_FIELDS', 'address, txHash, and amount are required', 400)
        );
      }
      try {
        const result = await runInTransaction(async () => {
          const screened = screenTransaction(address, txHash, Number(amount));
          if (screened.flagged) {
            await flagTransaction(address, txHash, screened);
          }
          return screened;
        });
        await cacheService.invalidate('compliance:queue');
        return res.json(createEnvelope(result));
      } catch (err: unknown) {
        return next(err);
      }
    }
  );

  // GET /compliance/queue
  router.get(
    '/queue',
    adminAuthMiddleware,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const params = parseOffsetParams(req.query as Record<string, unknown>);
        const result = await cacheService.getOrSet(
          'compliance:queue',
          async () => paginateArray(getFlaggedTransactions(), params),
          { ttlSeconds: 30 }
        );
        return res.json(createEnvelopeWithPagination(result));
      } catch (err: unknown) {
        return next(err);
      }
    }
  );

  // POST /compliance/flags/:id/review
  router.post(
    '/flags/:id/review',
    adminAuthMiddleware,
    rateLimiter,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      const { id } = req.params;
      const { decision, notes } = req.body as { decision: 'approved' | 'rejected'; notes?: string };
      if (!decision || !['approved', 'rejected'].includes(decision)) {
        return next(
          new AppError('INVALID_DECISION', 'decision must be "approved" or "rejected"', 400)
        );
      }
      try {
        await runInTransaction(async () => {
          await reviewFlag(id, req.adminId ?? 'admin', decision, notes);
        });
        await cacheService.invalidate('compliance:queue');
        await cacheService.invalidate('compliance:audit-log');
        return res.json(createEmptyEnvelope({ reviewed: true }));
      } catch (err: unknown) {
        return next(
          new AppError('FLAG_REVIEW_FAILED', err instanceof Error ? err.message : 'Not found', 404)
        );
      }
    }
  );

  // GET /compliance/audit-log
  router.get(
    '/audit-log',
    adminAuthMiddleware,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const params = parseOffsetParams(req.query as Record<string, unknown>);
        const result = await cacheService.getOrSet(
          'compliance:audit-log',
          async () => paginateArray(getAuditLog(), params),
          { ttlSeconds: 30 }
        );
        return res.json(createEnvelopeWithPagination(result));
      } catch (err: unknown) {
        return next(err);
      }
    }
  );

  return router;
}
