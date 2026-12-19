/**
 * Centralized cache configuration and constants.
 *
 * Consolidates TTL values and cache key prefixes across the application
 * to ensure consistency and make maintenance easier.
 */

/**
 * Cache TTL (Time-To-Live) values in seconds, organized by domain/use case.
 */
export const CACHE_TTL_SECONDS = {
  // ── Default ────────────────────────────────────────────────────────────────
  DEFAULT: 3600, // 1 hour

  // ── Analytics ──────────────────────────────────────────────────────────────
  ANALYTICS_HTTP_RESPONSE: 3600, // 1 hour - HTTP response caching for analytics endpoints

  // ── Group State ────────────────────────────────────────────────────────────
  GROUP_STATE: 10, // 10 seconds - short-lived group state cache

  // ── IPFS Metadata ──────────────────────────────────────────────────────────
  IPFS_GROUP_METADATA: 300, // 5 minutes - IPFS group metadata cache
} as const;

/**
 * Cache key prefixes, organized by domain/use case.
 * Ensures consistent, namespaced key construction across modules.
 */
export const CACHE_KEY_PREFIXES = {
  // ── HTTP/Analytics ────────────────────────────────────────────────────────
  HTTP_CACHE: 'http_cache',
  ANALYTICS: 'analytics',

  // ── Group State ────────────────────────────────────────────────────────────
  GROUP_STATE: 'group_state',

  // ── IPFS ───────────────────────────────────────────────────────────────────
  IPFS_GROUP_METADATA: 'ipfs:group:cache',
} as const;

/**
 * Separator used in multi-part cache keys.
 */
export const CACHE_KEY_SEPARATOR = ':' as const;

/**
 * Cache namespaces (domains) used by the unified CacheService.
 * Each namespace maps to a default TTL and an invalidation strategy.
 */
export type CacheNamespace =
  | 'default'
  | 'analytics'
  | 'group_state'
  | 'ipfs_group_metadata';

/**
 * Invalidation strategies supported by the unified cache abstraction.
 *
 * - `ttl`: entries expire naturally after their TTL; no active invalidation.
 * - `write_through`: invalidated explicitly by the writer on mutation.
 * - `event_driven`: invalidated when a domain event (e.g. group update) fires.
 */
export type CacheInvalidationStrategy =
  | 'ttl'
  | 'write_through'
  | 'event_driven';

/**
 * Per-namespace cache policy: TTL plus invalidation strategy.
 */
export interface CachePolicy {
  /** Default TTL in seconds for entries in this namespace. */
  ttlSeconds: number;
  /** How entries in this namespace are invalidated. */
  invalidation: CacheInvalidationStrategy;
  /** Key prefix used when constructing namespaced keys. */
  prefix: string;
}

/**
 * Centralized TTL + invalidation policy for every cache namespace.
 * This is the single source of truth consumed by the unified CacheService.
 */
export const CACHE_POLICY: Record<CacheNamespace, CachePolicy> = {
  default: {
    ttlSeconds: CACHE_TTL_SECONDS.DEFAULT,
    invalidation: 'ttl',
    prefix: CACHE_KEY_PREFIXES.HTTP_CACHE,
  },
  analytics: {
    ttlSeconds: CACHE_TTL_SECONDS.ANALYTICS_HTTP_RESPONSE,
    invalidation: 'ttl',
    prefix: CACHE_KEY_PREFIXES.ANALYTICS,
  },
  group_state: {
    ttlSeconds: CACHE_TTL_SECONDS.GROUP_STATE,
    invalidation: 'event_driven',
    prefix: CACHE_KEY_PREFIXES.GROUP_STATE,
  },
  ipfs_group_metadata: {
    ttlSeconds: CACHE_TTL_SECONDS.IPFS_GROUP_METADATA,
    invalidation: 'write_through',
    prefix: CACHE_KEY_PREFIXES.IPFS_GROUP_METADATA,
  },
} as const;

/**
 * Resolve the cache policy for a namespace, falling back to `default`.
 */
export function getCachePolicy(namespace: CacheNamespace = 'default'): CachePolicy {
  return CACHE_POLICY[namespace] ?? CACHE_POLICY.default;
}

/**
 * Build a namespaced cache key using the namespace prefix and separator.
 */
export function buildCacheKey(namespace: CacheNamespace, ...parts: Array<string | number>): string {
  const { prefix } = getCachePolicy(namespace);
  return [prefix, ...parts.map(String)].join(CACHE_KEY_SEPARATOR);
}
