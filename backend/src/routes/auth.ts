import { Router } from 'express';

import { jwtAuthMiddleware } from '../modules/auth/auth_middleware';
import {
  generateChallenge,
  verifySignature,
  issueJwt,
  issueRefreshToken,
  rotateRefreshToken,
  revokeSession,
  revokeAllSessions,
} from '../modules/auth/auth_service';
import { AppError } from '../lib/errors';
import { createEnvelope } from '../lib/response-envelope';
import { validateBody, schemas } from '../lib/validation';
import { logger } from '../logger';
import { config } from '../config';
import { runInTransaction } from '../lib/transaction';
import { rateLimiter } from '../rate_limiter';
import { cacheService } from '../cacheMiddleware';

import type { AuthenticatedRequest } from '../modules/auth/auth_middleware';
import type { Request, Response, NextFunction } from 'express';

/**
 * Auth routes for Stellar wallet-based authentication.
 *
 * POST /api/auth/challenge          — Request sign challenge
 * POST /api/auth/verify             — Verify signature → access + refresh tokens
 * POST /api/auth/refresh            — Rotate refresh token → new token pair
 * POST /api/auth/logout             — Revoke current session family
 * POST /api/auth/logout-everywhere  — Revoke all sessions for the wallet (requires JWT)
 *
 * Note: Legacy endpoints /auth/login-old and /auth/refresh-legacy have been
 * removed (issue #38). Clients must use the current endpoints above.
 */
export function createAuthRouter(): Router {
  const router = Router();

  // POST /api/auth/challenge
  router.post(
    '/challenge',
    rateLimiter({ windowMs: config.auth.challengeRateLimitWindowMs, max: config.auth.challengeRateLimitMax }),
    validateBody(schemas.authChallenge),
    async (req: Request, res: Response, next: NextFunction) => {
      const { walletAddress } = req.body;
      try {
        const challenge = await runInTransaction(async () => generateChallenge(walletAddress));
        logger.info('Auth challenge issued', { walletAddress });
        return res.json(createEnvelope({ challenge }));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to generate challenge';
        logger.warn('Auth challenge failed', { walletAddress, error: message });
        return next(new AppError('CHALLENGE_FAILED', message, 400));
      }
    }
  );

  // POST /api/auth/verify
  router.post(
    '/verify',
    rateLimiter({ windowMs: config.auth.verifyRateLimitWindowMs, max: config.auth.verifyRateLimitMax }),
    validateBody(schemas.authVerify),
    async (req: Request, res: Response, next: NextFunction) => {
      const { walletAddress, challenge, signature } = req.body;

      try {
        const isValid = await verifySignature(walletAddress, challenge, signature);

        if (!isValid) {
          logger.warn('Auth verification failed — invalid signature', { walletAddress });
          return next(new AppError('INVALID_SIGNATURE', 'Invalid signature', 401));
        }

        const { accessToken, refreshToken } = await runInTransaction(async () => {
          const access = issueJwt(walletAddress);
          const refresh = await issueRefreshToken(walletAddress);
          return { accessToken: access, refreshToken: refresh };
        });

        await cacheService.invalidate(`auth:session:${walletAddress}`);
        logger.info('Auth verification successful', { walletAddress });
        return res.json(createEnvelope({ accessToken, refreshToken }));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Verification failed';
        logger.warn('Auth verify error', { walletAddress, error: message });
        return next(new AppError('VERIFICATION_FAILED', message, 401));
      }
    }
  );

  /**
   * POST /api/auth/refresh
   * Body: { refreshToken }
   * Returns: { accessToken, refreshToken }
   *
   * Rotates the refresh token (one-time-use). Reuse invalidates the whole session family.
   */
  router.post(
    '/refresh',
    rateLimiter({ windowMs: config.auth.refreshRateLimitWindowMs, max: config.auth.refreshRateLimitMax }),
    validateBody(schemas.authRefresh),
    async (req: Request, res: Response, next: NextFunction) => {
      const { refreshToken } = req.body;
      try {
        const tokens = await runInTransaction(async () => rotateRefreshToken(refreshToken));
        return res.status(200).json(createEnvelope(tokens));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Token rotation failed';
        logger.warn('Refresh token rotation failed', { error: message });
        // 401 for all token errors — don't leak internal reason on reuse
        return next(new AppError('TOKEN_ROTATION_FAILED', message, 401));
      }
    }
  );

  /**
   * POST /api/auth/logout
   * Body: { refreshToken }
   * Revokes the session family containing this token (no JWT required — token is proof).
   */
  router.post('/logout', validateBody(schemas.authRefresh), async (req: Request, res: Response) => {
    const { refreshToken } = req.body;
    try {
      await runInTransaction(async () => revokeSession(refreshToken));
      return res.status(200).json(createEnvelope({ message: 'Logged out' }));
    } catch (error) {
      logger.warn('Logout error', { error: String(error) });
      return res.json(createEnvelope({ message: 'Logged out' })); // idempotent
    }
  });

  /**
   * POST /api/auth/logout-everywhere
   * Requires: Authorization: Bearer <accessToken>
   * Immediately revokes ALL refresh token sessions for the authenticated wallet.
   */
  router.post(
    '/logout-everywhere',
    jwtAuthMiddleware,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        await runInTransaction(async () => revokeAllSessions(req.walletAddress!));
        await cacheService.invalidate(`auth:session:${req.walletAddress}`);
        logger.info('All sessions revoked', { walletAddress: req.walletAddress });
        return res.json(createEnvelope({ message: 'All sessions revoked' }));
      } catch (error) {
        logger.error('logout-everywhere error', { error: String(error) });
        return next(new AppError('REVOKE_SESSIONS_FAILED', 'Failed to revoke sessions', 500));
      }
    }
  );

  return router;
}
