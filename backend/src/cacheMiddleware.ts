/**
 * Cache middleware for Express applications.
 *
 * This module is a thin facade over the shared cache modules:
 *  - Core cache operations are delegated to `./redis`.
 *  - HTTP response caching is implemented here and builds keys
 *    exclusively via `CacheKeyBuilder.httpResponse(url)` from
 *    `./lib/cache-key-builder`.
 *  - TTLs are sourced from `CACHE_TTL_SECONDS` in `./lib/cache-config`.
 *
 * No key construction or TTL literals should live in this file; use the
 * shared helpers so conventions stay consistent across the backend.
 */

import type { Request, Response, NextFunction } from 'express';

import {
  get as redisGet,
  set as redisSet,
  del as redisDel,
  delPattern as redisDelPattern,
  recordHit,
  recordMiss,
} from './redis';
import { CacheKeyBuilder } from './lib/cache-key-builder';
import { CACHE_TTL_SECONDS } from './lib/cache-config';

export { recordHit, recordMiss, getCacheStats } from './redis';

/**
 * Centralized TTL policy for the cache layer.
 *
 * All cache writes should resolve their TTL through {@link resolveTtlSeconds}
 * so that defaults and overrides stay consistent across the backend.
 */
export const CACHE_TTL_POLICY = {
  /** Default TTL (seconds) sourced from the shared cache config. */
  defaultSeconds: CACHE_TTL_SECONDS,
  /** Minimum allowed TTL (seconds). */
  minSeconds: 1,
  /** Maximum allowed TTL (seconds). */
  maxSeconds: 24 * 60 * 60,
} as const;

/**
 * Resolve a TTL (in seconds) according to the centralized TTL policy.
 *
 * Invalid or out-of-range overrides fall back to the policy default.
 */
export function resolveTtlSeconds(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isFinite(override) &&
    override >= CACHE_TTL_POLICY.minSeconds &&
    override <= CACHE_TTL_POLICY.maxSeconds
  ) {
    return Math.floor(override);
  }
  return CACHE_TTL_POLICY.defaultSeconds;
}

/**
 * Options accepted by {@link CacheService.set}.
 */
export interface CacheSetOptions {
  /** Override the default TTL (in seconds). */
  ttlSeconds?: number;
  /** Tags associated with the entry for tag-based invalidation. */
  tags?: string[];
}

/**
 * Single cache abstraction used across the backend.
 *
 * Wraps the shared Redis client and adds:
 *  - centralized TTL resolution ({@link CACHE_TTL_POLICY})
 *  - tag-based invalidation ({@link CacheService.invalidateByTag})
 *  - a `wrap` helper for read-through caching
 */
export class CacheService {
  private readonly tagIndex = new Map<string, Set<string>>();

  /** Read a value from the cache. Returns `null` on miss or read failure. */
  async get<T = unknown>(key: string): Promise<T | null> {
    try {
      const value = await redisGet(key);
      if (value === null || value === undefined) {
        return null;
      }
      return value as T;
    } catch {
      return null;
    }
  }

  /** Write a value to the cache with a resolved TTL and optional tags. */
  async set(key: string, value: unknown, options: CacheSetOptions = {}): Promise<void> {
    const ttlSeconds = resolveTtlSeconds(options.ttlSeconds);
    try {
      await redisSet(key, value, ttlSeconds);
    } catch {
      // Cache write failures must not break the request path.
      return;
    }
    if (options.tags && options.tags.length > 0) {
      for (const tag of options.tags) {
        let keys = this.tagIndex.get(tag);
        if (!keys) {
          keys = new Set<string>();
          this.tagIndex.set(tag, keys);
        }
        keys.add(key);
      }
    }
  }

  /** Delete a single key from the cache. */
  async del(key: string): Promise<void> {
    try {
      await redisDel(key);
    } catch {
      // Ignore cache delete failures.
    }
    for (const keys of this.tagIndex.values()) {
      keys.delete(key);
    }
  }

  /** Delete all keys matching a glob pattern. */
  async delPattern(pattern: string): Promise<void> {
    try {
      await redisDelPattern(pattern);
    } catch {
      // Ignore cache delete failures.
    }
  }

  /**
   * Read-through helper: returns the cached value when present, otherwise
   * invokes `loader`, stores the result, and returns it.
   */
  async wrap<T>(
    key: string,
    loader: () => Promise<T> | T,
    options: CacheSetOptions = {},
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) {
      recordHit();
      return cached;
    }
    recordMiss();
    const value = await loader();
    if (value !== undefined && value !== null) {
      await this.set(key, value, options);
    }
    return value;
  }

  /** Invalidate every key associated with the given tag. */
  async invalidateByTag(tag: string): Promise<void> {
    const keys = this.tagIndex.get(tag);
    if (!keys || keys.size === 0) {
      this.tagIndex.delete(tag);
      return;
    }
    const toDelete = Array.from(keys);
    this.tagIndex.delete(tag);
    for (const key of toDelete) {
      await this.del(key);
    }
  }

  /** Clear the in-memory tag index (useful for tests). */
  clearTagIndex(): void {
    this.tagIndex.clear();
  }
}

/** Shared singleton cache service. */
export const cacheService = new CacheService();

/** Convenience wrappers delegating to the shared {@link cacheService}. */
export const get = <T = unknown>(key: string): Promise<T | null> => cacheService.get<T>(key);
export const set = (key: string, value: unknown, ttlSeconds?: number): Promise<void> =>
  cacheService.set(key, value, { ttlSeconds });
export const del = (key: string): Promise<void> => cacheService.del(key);
export const delPattern = (pattern: string): Promise<void> => cacheService.delPattern(pattern);
export const invalidateByTag = (tag: string): Promise<void> => cacheService.invalidateByTag(tag);
=======

/**
 * Options for {@link httpResponseCache}.
 */
export interface HttpResponseCacheOptions {
  /**
   * Override the default TTL (in seconds). When omitted, the value from
   * `CACHE_TTL_SECONDS` in `lib/cache-config` is used.
   */
  ttlSeconds?: number;
  /**
   * Only cache responses for these HTTP methods. Defaults to `['GET']`.
   */
  methods?: string[];
  /**
   * Optional predicate to skip caching for specific requests.
   */
  skip?: (req: Request) => boolean;
}

/**
 * Express middleware that caches HTTP responses.
 *
 * Cache keys are built exclusively via `CacheKeyBuilder.httpResponse(url)`
 * to keep key conventions consistent. On a cache hit, the stored body is
 * written directly and the request short-circuits. On a miss, the response
 * body is captured and stored with the configured TTL.
 */
export function httpResponseCache(options: HttpResponseCacheOptions = {}) {
  const methods = (options.methods ?? ['GET']).map((m) => m.toUpperCase());
  const ttlSeconds = resolveTtlSeconds(options.ttlSeconds);

  return async function cacheMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    if (!methods.includes(req.method.toUpperCase())) {
      next();
      return;
    }

    if (options.skip && options.skip(req)) {
      next();
      return;
    }

    const key = CacheKeyBuilder.httpResponse(req.originalUrl ?? req.url);

    try {
      const cached = await cacheService.get(key);
      if (cached !== null && cached !== undefined) {
        recordHit();
        res.setHeader('X-Cache', 'HIT');
        res.send(cached);
        return;
      }
    } catch {
      // On cache read failure, fall through to the normal handler.
    }

    recordMiss();
    res.setHeader('X-Cache', 'MISS');

    const originalSend = res.send.bind(res);
    res.send = function patchedSend(body?: unknown): Response {
      // Only cache successful responses.
      if (res.statusCode >= 200 && res.statusCode < 300 && body !== undefined) {
        const payload =
          typeof body === 'string' || Buffer.isBuffer(body)
            ? body
            : JSON.stringify(body);
        // Fire-and-forget; failures must not break the response path.
        void cacheService.set(key, payload, { ttlSeconds }).catch(() => undefined);
      }
      return originalSend(body);
    } as Response['send'];

    next();
  };
}

export default httpResponseCache;