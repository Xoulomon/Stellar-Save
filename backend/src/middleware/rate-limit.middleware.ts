import { Injectable } from '@nestjs/common';

import { createRateLimiterMiddleware, createAuthRateLimiterMiddleware } from '../rate_limiter';

import type { NestMiddleware } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';


/**
 * Global rate limiting middleware for general endpoints.
 * - Unauthenticated traffic: per-IP limits (default: 100 req / 15 min).
 * - Authenticated traffic with user id: per-user limits (bypasses IP bucket).
 * - Backed by the unified RateLimiter (Redis store when configured).
 */
@Injectable()
export class RateLimitMiddleware implements NestMiddleware {
  private middleware = createRateLimiterMiddleware();

  use(req: Request, res: Response, next: NextFunction) {
    this.middleware(req, res, next);
  }
}

/**
 * Strict rate limiting for authentication and admin endpoints.
 * - 10 requests per 15 minutes per IP, regardless of auth state.
 * - Applied to login, token verification, and admin operations.
 * - Backed by the unified RateLimiter (Redis store when configured).
 */
@Injectable()
export class AuthRateLimitMiddleware implements NestMiddleware {
  private middleware = createAuthRateLimiterMiddleware();

  use(req: Request, res: Response, next: NextFunction) {
    this.middleware(req, res, next);
  }
}