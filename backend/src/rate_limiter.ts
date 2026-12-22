import type { NextFunction, Request, Response } from 'express';
import { MS_PER_MINUTE } from './lib/time-units';

export interface RateLimitPolicy {
  windowMs: number;
  max: number;
}

export interface RateLimiterOptions {
  ipPolicy?: RateLimitPolicy;
  userPolicy?: RateLimitPolicy;
  apiKeyPolicy?: RateLimitPolicy;
  now?: () => number;
  /** Optional Redis client (or compatible subset) used as the backing store. */
  redis?: RedisLikeClient;
  /** Optional key prefix for namespacing Redis keys. */
  keyPrefix?: string;
}

export interface AuthenticatedRateLimitRequest extends Request {
  adminId?: string;
  userId?: string;
  user?: { id?: string };
  apiKey?: string;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

/**
 * Minimal Redis client surface required by the limiter. Compatible with
 * ioredis and node-redis v4 clients (eval / incr / pexpire / pttl / del).
 */
export interface RedisLikeClient {
  eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
  incr?(key: string): Promise<number>;
  pexpire?(key: string, ms: number): Promise<unknown>;
  pttl?(key: string): Promise<number>;
  del?(key: string): Promise<unknown>;
}

interface StoreEntry {
  count: number;
  resetAtMs: number;
}

/**
 * Atomic fixed-window increment script: increments the counter and sets the
 * expiry on first use, returning [count, pttl].
 */
const INCR_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return {current, ttl}
`;

/**
 * In-memory fixed-window store used as a fallback when Redis is unavailable
 * or not configured (e.g. unit tests).
 */
export class InMemoryRateLimitStore {
  private readonly store = new Map<string, StoreEntry>();

  async increment(key: string, windowMs: number, nowMs: number): Promise<{ count: number; resetAtMs: number }> {
    const existing = this.store.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      const resetAtMs = nowMs + windowMs;
      this.store.set(key, { count: 1, resetAtMs });
      return { count: 1, resetAtMs };
    }
    existing.count += 1;
    return { count: existing.count, resetAtMs: existing.resetAtMs };
  }

  clear(): void {
    this.store.clear();
  }
}

/**
 * Unified rate limiter supporting keyed limits (IP, user, API key) with
 * configurable window/max, backed by Redis (atomic INCR + PEXPIRE via Lua)
 * with an in-memory fallback.
 */
export class RateLimiter {
  private readonly redis?: RedisLikeClient;
  private readonly fallback = new InMemoryRateLimitStore();
  private readonly keyPrefix: string;
  private readonly now: () => number;

  constructor(options: RateLimiterOptions = {}) {
    this.redis = options.redis;
    this.keyPrefix = options.keyPrefix ?? 'ratelimit:';
    this.now = options.now ?? (() => Date.now());
  }

  private async incrementRedis(key: string, windowMs: number): Promise<{ count: number; resetAtMs: number }> {
    const redis = this.redis as RedisLikeClient;
    const result = await redis.eval(INCR_WINDOW_LUA, 1, key, windowMs);
    if (Array.isArray(result) && result.length >= 2) {
      const count = Number(result[0]);
      const ttl = Number(result[1]);
      const effectiveTtl = ttl > 0 ? ttl : windowMs;
      return { count, resetAtMs: this.now() + effectiveTtl };
    }
    throw new Error('Unexpected Redis rate limiter response');
  }

  async consume(key: string, policy: RateLimitPolicy): Promise<RateLimitResult> {
    const nowMs = this.now();
    const fullKey = `${this.keyPrefix}${key}`;

    let count: number;
    let resetAtMs: number;

    if (this.redis) {
      try {
        const res = await this.incrementRedis(fullKey, policy.windowMs);
        count = res.count;
        resetAtMs = res.resetAtMs;
      } catch {
        const res = await this.fallback.increment(fullKey, policy.windowMs, nowMs);
        count = res.count;
        resetAtMs = res.resetAtMs;
      }
    } else {
      const res = await this.fallback.increment(fullKey, policy.windowMs, nowMs);
      count = res.count;
      resetAtMs = res.resetAtMs;
    }

    const allowed = count <= policy.max;
    return {
      allowed,
      limit: policy.max,
      remaining: Math.max(0, policy.max - count),
      resetAtMs,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
    };
  }

  /** Reset a specific key (useful in tests). */
  async reset(key: string): Promise<void> {
    const fullKey = `${this.keyPrefix}${key}`;
    if (this.redis?.del) {
      try {
        await this.redis.del(fullKey);
      } catch {
        // ignore Redis errors on reset
      }
    }
    this.fallback.clear();
  }
}

function readHeaderValue(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (Array.isArray(value) && value[0]?.trim()) return value[0].trim();
  return undefined;
}

function extractUserId(req: AuthenticatedRateLimitRequest): string | undefined {
  const explicitUserId = req.userId || req.adminId || req.user?.id;
  if (explicitUserId) return explicitUserId;
  return readHeaderValue(req.headers['x-user-id']);
}

function isAuthenticated(req: AuthenticatedRateLimitRequest): boolean {
  if (req.adminId || req.userId || req.user?.id) return true;
  return Boolean(readHeaderValue(req.headers.authorization));
}

function extractIp(req: Request): string {
  const forwarded = readHeaderValue(req.headers['x-forwarded-for']);
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function extractApiKey(req: AuthenticatedRateLimitRequest): string | undefined {
  if (req.apiKey) return req.apiKey;
  return readHeaderValue(req.headers['x-api-key']);
}

function applyRateLimitHeaders(res: Response, result: RateLimitResult): void {
  res.setHeader('X-RateLimit-Limit', String(result.limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAtMs / 1000)));
}

function sendRateLimited(res: Response, result: RateLimitResult, body: Record<string, unknown>): void {
  res.setHeader('Retry-After', String(result.retryAfterSeconds));
  res.status(429).json(body);
}

// 15-minute window constants
const WINDOW_15_MIN = 15 * MS_PER_MINUTE;

/**
 * Sliding-window rate limiter.
 * - Unauthenticated traffic: per-IP limits (default: 100 req / 15 min).
 * - Authenticated traffic with user id: per-user limits (bypasses IP bucket).
 * - Authenticated traffic without user id: bypassed.
 */
export function createRateLimiterMiddleware(options: RateLimiterOptions = {}) {
  const ipPolicy: RateLimitPolicy = options.ipPolicy ?? { windowMs: WINDOW_15_MIN, max: 100 };
  const userPolicy: RateLimitPolicy = options.userPolicy ?? { windowMs: WINDOW_15_MIN, max: 200 };
  const apiKeyPolicy: RateLimitPolicy = options.apiKeyPolicy ?? { windowMs: WINDOW_15_MIN, max: 100 };
  const limiter = new RateLimiter(options);

  return (req: AuthenticatedRateLimitRequest, res: Response, next: NextFunction): void => {
    const userId = extractUserId(req);
    const authenticated = isAuthenticated(req);
    const apiKey = extractApiKey(req);

    if (authenticated && !userId) {
      next();
      return;
    }

    let key: string;
    let policy: RateLimitPolicy;
    if (apiKey) {
      key = `apikey:${apiKey}`;
      policy = apiKeyPolicy;
    } else if (userId && authenticated) {
      key = `user:${userId}`;
      policy = userPolicy;
    } else {
      key = `ip:${extractIp(req)}`;
      policy = ipPolicy;
    }

    limiter
      .consume(key, policy)
      .then((result) => {
        applyRateLimitHeaders(res, result);
        if (!result.allowed) {
          sendRateLimited(res, result, { error: 'Too many requests' });
          return;
        }
        next();
      })
      .catch((err) => next(err));
  };
}

/**
 * Stricter rate limiter for authentication/admin endpoints.
 * Applies per-IP: 10 requests per 15 minutes regardless of auth state.
 * Use on any endpoint that validates credentials (login, admin auth, etc.).
 */
export function createAuthRateLimiterMiddleware(
  options: Pick<RateLimiterOptions, 'now' | 'redis' | 'keyPrefix'> = {},
) {
  const policy: RateLimitPolicy = { windowMs: WINDOW_15_MIN, max: 10 };
  const limiter = new RateLimiter(options);

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = extractIp(req);
    limiter
      .consume(`auth:ip:${ip}`, policy)
      .then((result) => {
        applyRateLimitHeaders(res, result);
        if (!result.allowed) {
          sendRateLimited(res, result, {
            error: 'Too many requests',
            retryAfter: result.retryAfterSeconds,
          });
          return;
        }
        next();
      })
      .catch((err) => next(err));
  };
}

/**
 * API-key rate limiter middleware built on the unified RateLimiter.
 * Applies per-API-key limits (default: 100 req / 15 min).
 */
export function createApiKeyRateLimiterMiddleware(
  options: Pick<RateLimiterOptions, 'now' | 'redis' | 'keyPrefix' | 'apiKeyPolicy'> = {},
) {
  const policy: RateLimitPolicy = options.apiKeyPolicy ?? { windowMs: WINDOW_15_MIN, max: 100 };
  const limiter = new RateLimiter(options);

  return (req: AuthenticatedRateLimitRequest, res: Response, next: NextFunction): void => {
    const apiKey = extractApiKey(req);
    if (!apiKey) {
      next();
      return;
    }

    limiter
      .consume(`apikey:${apiKey}`, policy)
      .then((result) => {
        applyRateLimitHeaders(res, result);
        if (!result.allowed) {
          sendRateLimited(res, result, { error: 'Too many requests' });
          return;
        }
        next();
      })
      .catch((err) => next(err));
  };
}
