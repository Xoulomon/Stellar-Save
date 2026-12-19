/**
 * Re-export shim for API stability.
 *
 * The analytics service implementation now lives in
 * `./modules/analytics/analytics_service`. This file is kept so existing
 * imports from `./analytics_service` continue to work unchanged.
 */
export * from './modules/analytics/analytics_service';
