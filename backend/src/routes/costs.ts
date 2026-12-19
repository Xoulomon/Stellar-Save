import { Router, type Request, type Response, type NextFunction } from 'express';

import { buildCostReport } from '../aws_cost_service';
import { cacheService } from '../cacheMiddleware';
import { config } from '../config';
import { AppError } from '../lib/errors';
import logger from '../logger';
import { rateLimiter } from '../rate_limiter';

const COST_REPORT_CACHE_KEY = 'costs:report';
const COST_REPORT_TTL_MS = config.cache.costReportTtlMs;

export function createCostRouter(): Router {
  const router = Router();

  /**
   * GET /api/v1/costs/report
   * Returns AWS cost breakdown, forecast, and Compute Optimizer recommendations.
   * Protected by x-admin-secret header (same as other admin routes).
   */
  router.get(
    '/report',
    rateLimiter({ windowMs: config.rateLimit.windowMs, max: config.rateLimit.max }),
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const cached = await cacheService.get(COST_REPORT_CACHE_KEY);
        if (cached) {
          res.json(cached);
          return;
        }

        const report = await buildCostReport();
        await cacheService.set(COST_REPORT_CACHE_KEY, report, COST_REPORT_TTL_MS);
        res.json(report);
      } catch (err) {
        logger.error({ err }, 'Failed to build cost report');
        next(new AppError('COST_REPORT_FAILED', 'Failed to fetch cost data from AWS', 500));
      }
    },
  );

  return router;
}