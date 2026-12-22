/**
 * @deprecated This module is a thin compatibility shim.
 *
 * The tiered Redis rate limiter has been unified into `./rate_limiter`.
 * All exports here are re-exported from the unified implementation so that
 * existing imports keep working without behavior changes.
 */
export {
  createTieredRateLimiter,
  getQuotaUsage,
  setEndpointCost,
  configureTier,
  getTierConfig,
  getConfiguredTiers,
} from './rate_limiter';

export type {
  RateLimitWindow,
  TierConfig,
  EndpointCost,
  WindowResult,
  QuotaUsage,
} from './rate_limiter';
