import { CacheService, CacheNamespace } from '../cacheMiddleware';
import { CacheKeyBuilder } from './cache-config';

/**
 * Group-state cache facade.
 *
 * All caching behavior (TTL policy, single-flight stampede protection,
 * hit/miss metrics and invalidation accounting) lives in the unified
 * `CacheService` in `cacheMiddleware.ts`. This class only maps the
 * group-state domain onto that abstraction so there is a single cache
 * implementation in the backend.
 */
export class GroupStateCache {
  /**
   * Return cached group state, or null on a cache miss.
   * Increments the appropriate Prometheus counter.
   */
  static async get<T = unknown>(contractId: string, groupId: string): Promise<T | null> {
    return CacheService.get<T>(CacheNamespace.GROUP_STATE, CacheKeyBuilder.groupState(contractId, groupId));
  }

  /**
   * Single-flight loader: if a fetch for this key is already in progress,
   * coalesce callers onto that promise instead of thundering to the DB.
   */
  static async getOrLoad<T = unknown>(
    contractId: string,
    groupId: string,
    loader: () => Promise<T>
  ): Promise<T> {
    return CacheService.getOrLoad<T>(
      CacheNamespace.GROUP_STATE,
      CacheKeyBuilder.groupState(contractId, groupId),
      loader
    );
  }

  /** Store group state with the configured group-state TTL. */
  static async set(contractId: string, groupId: string, state: unknown): Promise<void> {
    await CacheService.set(
      CacheNamespace.GROUP_STATE,
      CacheKeyBuilder.groupState(contractId, groupId),
      state
    );
  }

  /** Invalidate a single group's cached state (called on relevant contract events). */
  static async invalidate(
    contractId: string,
    groupId: string,
    eventType = 'unknown'
  ): Promise<void> {
    await CacheService.invalidate(
      CacheNamespace.GROUP_STATE,
      CacheKeyBuilder.groupState(contractId, groupId),
      eventType
    );
  }

  /**
   * Invalidate all cached states for a contract.
   * Used when a contract event doesn't carry a specific groupId.
   */
  static async invalidateContract(contractId: string, eventType = 'unknown'): Promise<void> {
    await CacheService.invalidatePattern(
      CacheNamespace.GROUP_STATE,
      CacheKeyBuilder.groupStatePattern(contractId),
      eventType
    );
  }
}

/**
 * Map a contract event type to the cache keys it must invalidate.
 * State-mutating events: contribution, payout, member_joined, group_created,
 * group_paused, group_unpaused, group_completed.
 */
const STATE_MUTATING_EVENTS = new Set([
  'contribution',
  'contribution_made',
  'contribute',
  'payout',
  'payout_received',
  'payoutreceived',
  'payout_processed',
  'member_joined',
  'memberjoined',
  'group_created',
  'groupcreated',
  'group_paused',
  'group_unpaused',
  'group_completed',
  'groupcompleted',
  'missed_contribution',
  'missedcontribution',
]);

export function isStateMutatingEvent(eventType: string): boolean {
  return STATE_MUTATING_EVENTS.has(eventType.toLowerCase().replace(/-/g, '_'));
}
