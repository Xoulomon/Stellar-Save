import { Router } from 'express';

import {
  getAmbassadorLeaderboard,
  getAmbassadorProfile,
  evaluateAmbassadorStatus,
  distributeRewards,
  saveAmbassadorProfile,
} from '../ambassador_service';
import { jwtAuthMiddleware, adminAuthMiddleware } from '../modules/auth/auth_middleware';
import { AppError } from '../lib/errors';
import { parseOffsetParams, paginateArray } from '../lib/pagination';
import {
  createEnvelope,
  createEnvelopeWithPagination,
  createEmptyEnvelope,
} from '../lib/response-envelope';
import { runInTransaction } from '../lib/transaction';
import { cacheService } from '../cacheMiddleware';
import { rateLimiter } from '../rate_limiter';

import type { NextFunction } from 'express';

const LEADERBOARD_CACHE_KEY = 'ambassadors:leaderboard';
const LEADERBOARD_TTL_SECONDS = 60;

export function createAmbassadorRouter(): Router {
  const router = Router();

  // GET /ambassadors/leaderboard — public
  router.get('/leaderboard', async (req, res, next: NextFunction) => {
    try {
      const { offset, limit } = parseOffsetParams(req.query as Record<string, unknown>);
      const cached = await cacheService.get<unknown[]>(LEADERBOARD_CACHE_KEY);
      const leaderboard = cached ?? getAmbassadorLeaderboard();
      if (!cached) {
        await cacheService.set(LEADERBOARD_CACHE_KEY, leaderboard, LEADERBOARD_TTL_SECONDS);
      }
      const { items, total } = paginateArray(leaderboard, offset, limit);
      res.json(createEnvelopeWithPagination(items, { offset, limit, total }));
    } catch (err: unknown) {
      next(err);
    }
  });

  // GET /ambassadors/:address — public
  router.get('/:address', async (req, res, next: NextFunction) => {
    try {
      const cacheKey = `ambassadors:profile:${req.params.address}`;
      const cached = await cacheService.get(cacheKey);
      if (cached) return res.json(createEnvelope(cached));

      const profile = getAmbassadorProfile(req.params.address);
      if (!profile) return next(new AppError('AMBASSADOR_NOT_FOUND', 'Ambassador not found', 404));
      await cacheService.set(cacheKey, profile, LEADERBOARD_TTL_SECONDS);
      return res.json(createEnvelope(profile));
    } catch (err: unknown) {
      return next(err);
    }
  });

  // POST /ambassadors/evaluate — JWT protected
  router.post(
    '/evaluate',
    jwtAuthMiddleware,
    rateLimiter({ windowMs: 60_000, max: 30 }),
    async (req, res, next: NextFunction) => {
      const { address, reputationScore, contributions, referrals } = req.body as {
        address: string;
        reputationScore: number;
        contributions: number;
        referrals: number;
      };

      if (!address || reputationScore == null || contributions == null || referrals == null) {
        return next(
          new AppError(
            'MISSING_FIELDS',
            'Missing required fields: address, reputationScore, contributions, referrals',
            400
          )
        );
      }

      try {
        const tier = evaluateAmbassadorStatus(address, reputationScore, contributions, referrals);
        if (!tier) return res.json(createEnvelope({ eligible: false, tier: null, profile: null }));

        const profile = await runInTransaction(async () => {
          const saved = saveAmbassadorProfile(
            address,
            tier,
            reputationScore,
            contributions,
            referrals
          );
          await cacheService.invalidate(LEADERBOARD_CACHE_KEY);
          await cacheService.invalidate(`ambassadors:profile:${address}`);
          return saved;
        });

        return res.json(createEnvelope({ eligible: true, tier, profile }));
      } catch (err: unknown) {
        return next(err);
      }
    }
  );

  // POST /ambassadors/:address/reward — admin protected
  router.post(
    '/:address/reward',
    adminAuthMiddleware,
    rateLimiter({ windowMs: 60_000, max: 10 }),
    async (req, res, next: NextFunction) => {
      const { amount } = req.body as { amount: number };
      if (amount == null || amount <= 0) {
        return next(new AppError('INVALID_AMOUNT', 'amount must be a positive number', 400));
      }
      try {
        await runInTransaction(async () => {
          distributeRewards(req.params.address, amount);
          await cacheService.invalidate(LEADERBOARD_CACHE_KEY);
          await cacheService.invalidate(`ambassadors:profile:${req.params.address}`);
        });
        return res.json(createEmptyEnvelope({ rewarded: true, amount }));
      } catch (err: unknown) {
        return next(
          new AppError(
            'AMBASSADOR_REWARD_FAILED',
            err instanceof Error ? err.message : 'Unknown error',
            404
          )
        );
      }
    }
  );

  return router;
}
