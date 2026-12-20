
/**
 * Compatibility shim.
 *
 * The API key rate limiting implementation has been unified into
 * `rate_limiter.ts` (backed by a Redis store). This module only re-exports
 * the unified implementation so existing imports keep working.
 */
export {
  apiKeyAuthMiddleware,
  recordApiUsage,
  type ApiKeyRequest,
} from './rate_limiter';
