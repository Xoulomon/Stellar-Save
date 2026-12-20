/**
 * Insurance pool REST endpoints (Issue #1012).
 *
 * GET  /api/v1/groups/:groupId/insurance         – balance + claim history
 * POST /api/v1/groups/:groupId/insurance/claim   – file a claim (demo)
 *
 * In production, balance is read from the on-chain insurance pool ledger entry
 * via the Soroban RPC.  For now we return deterministic mock data so the UI
 * can be built and tested without a live contract.
 */

import { Router } from 'express';

import { config } from '../config';
import { AppError } from '../lib/errors';
import { paginate, parsePaginationQuery } from '../lib/pagination';
import { runInTransaction } from '../lib/transaction';
import { cacheService } from '../cacheMiddleware';
import { rateLimiter } from '../rate_limiter';

import type { NextFunction } from 'express';

export interface InsuranceClaim {
  id: string;
  groupId: string;
  claimant: string;
  amount: number; // in XLM
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string; // ISO-8601
  resolvedAt?: string;
}

export interface InsurancePool {
  groupId: string;
  enabled: boolean;
  balance: number; // in XLM
  premiumRate: number; // 0.0–1.0  (e.g. 0.05 = 5 % of contribution)
  claims: InsuranceClaim[];
}

// In-memory store (replace with Prisma in production)
const pools = new Map<string, InsurancePool>();

const INSURANCE_CACHE_TTL_MS = config.insurance.cacheTtlMs;

function poolCacheKey(groupId: string): string {
  return `insurance:pool:${groupId}`;
}

function getOrCreate(groupId: string): InsurancePool {
  if (!pools.has(groupId)) {
    pools.set(groupId, {
      groupId,
      enabled: false,
      balance: 0,
      premiumRate: 0.05,
      claims: [],
    });
  }
  return pools.get(groupId)!;
}

export function createInsuranceRouter(): Router {
  const router = Router({ mergeParams: true });

  // GET /api/v1/groups/:groupId/insurance
  router.get('/', async (req, res) => {
    const groupId = req.params['groupId'] as string;
    const cacheKey = poolCacheKey(groupId);
    const cached = await cacheService.get<InsurancePool>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const pool = getOrCreate(groupId);
    await cacheService.set(cacheKey, pool, INSURANCE_CACHE_TTL_MS);
    res.json(pool);
  });

  // GET /api/v1/groups/:groupId/insurance/claims
  // Paginated claim history (standardized pagination, Issue #2064)
  router.get('/claims', (req, res) => {
    const pool = getOrCreate(req.params['groupId'] as string);
    const { page, pageSize } = parsePaginationQuery(req.query as Record<string, unknown>);
    res.json(paginate(pool.claims, page, pageSize));
  });

  // PUT /api/v1/groups/:groupId/insurance
  // Enable/update insurance settings (called on group creation or update)
  router.put('/', async (req, res) => {
    const groupId = req.params['groupId'] as string;
    const { enabled, premiumRate, initialBalance } = req.body as {
      enabled?: boolean;
      premiumRate?: number;
      initialBalance?: number;
    };

    const pool = await runInTransaction(async () => {
      const current = getOrCreate(groupId);

      if (typeof enabled === 'boolean') current.enabled = enabled;
      if (typeof premiumRate === 'number' && premiumRate >= 0 && premiumRate <= 1) {
        current.premiumRate = premiumRate;
      }
      if (typeof initialBalance === 'number' && initialBalance >= 0) {
        current.balance += initialBalance;
      }

      pools.set(groupId, current);
      return current;
    });

    await cacheService.invalidate(poolCacheKey(groupId));
    res.json(pool);
  });

  // POST /api/v1/groups/:groupId/insurance/claim
  router.post(
    '/claim',
    rateLimiter({ windowMs: config.rateLimit.windowMs, max: config.rateLimit.max }),
    async (req, res, next: NextFunction) => {
      const groupId = req.params['groupId'] as string;
      const pool = getOrCreate(groupId);

      if (!pool.enabled) {
        return next(
          new AppError('INSURANCE_NOT_ENABLED', 'Insurance pool is not enabled for this group.', 400)
        );
      }

      const { claimant, amount, reason } = req.body as {
        claimant?: string;
        amount?: number;
        reason?: string;
      };

      if (!claimant || !amount || !reason) {
        return next(
          new AppError('MISSING_FIELDS', 'claimant, amount, and reason are required.', 400)
        );
      }

      if (amount > pool.balance) {
        return next(
          new AppError('INSUFFICIENT_BALANCE', 'Insufficient insurance pool balance.', 400)
        );
      }

      const claim: InsuranceClaim = {
        id: `claim-${Date.now()}`,
        groupId,
        claimant,
        amount,
        reason,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };

      await runInTransaction(async () => {
        pool.claims.push(claim);
        pools.set(groupId, pool);
      });

      await cacheService.invalidate(poolCacheKey(groupId));
      res.status(201).json(claim);
    }
  );

  return router;
}
