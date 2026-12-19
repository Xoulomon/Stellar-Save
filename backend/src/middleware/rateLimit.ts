// Rate-limiting middleware backed by the unified Redis-backed RateLimiter
import type { Request, Response, NextFunction } from 'express';
import { RateLimiter, rateLimiter } from '../rate_limiter';

export interface RateLimitMiddlewareOptions {
  /** Maximum number of requests allowed per window. */
  limit?: number;
  /** Window length in milliseconds. */
  windowMs?: number;
  /** Optional custom key generator (defaults to API key or client IP). */
  keyGenerator?: (req: Request) => string;
  /** Optional custom limiter instance (defaults to the shared singleton). */
  limiter?: RateLimiter;
  /** Whether to send standard rate limit headers. Defaults to true. */
  standardHeaders?: boolean;
}

const DEFAULT_LIMIT = 100;
const DEFAULT_WINDOW_MS = 60_000;

function defaultKeyGenerator(req: Request): string {
  const apiKey =
    (req.headers['x-api-key'] as string | undefined) ||
    (typeof req.query?.api_key === 'string' ? (req.query.api_key as string) : undefined);

  if (apiKey) {
    return `api-key:${apiKey}`;
  }

  const forwardedFor = req.headers['x-forwarded-for'];
  const ip =
    (typeof forwardedFor === 'string' ? forwardedFor.split(',')[0].trim() : undefined) ||
    req.ip ||
    req.socket?.remoteAddress ||
    'unknown';

  return `ip:${ip}`;
}

/**
 * Creates an Express middleware that enforces rate limits using the unified
 * Redis-backed RateLimiter. Falls back to the shared singleton limiter when
 * no custom instance is provided.
 */
export function createRateLimitMiddleware(options: RateLimitMiddlewareOptions = {}) {
  const {
    limit = DEFAULT_LIMIT,
    windowMs = DEFAULT_WINDOW_MS,
    keyGenerator = defaultKeyGenerator,
    limiter = rateLimiter,
    standardHeaders = true,
  } = options;

  return async function rateLimit(req: Request, res: Response, next: NextFunction) {
    try {
      const key = keyGenerator(req);
      const result = await limiter.consume(key, { limit, windowMs });

      if (standardHeaders) {
        res.setHeader('RateLimit-Limit', String(result.limit));
        res.setHeader('RateLimit-Remaining', String(Math.max(0, result.remaining)));
        res.setHeader('RateLimit-Reset', String(Math.ceil(result.resetAt / 1000)));
      }

      if (!result.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error: 'Too Many Requests',
          message: 'Rate limit exceeded. Please try again later.',
          retryAfter: retryAfterSeconds,
        });
        return;
      }

      next();
    } catch (err) {
      // Fail open: do not block traffic if the rate limiter store is unavailable.
      next();
    }
  };
}

// Default export preserves the original middleware signature for existing callers.
const rateLimit = createRateLimitMiddleware();
export default rateLimit;