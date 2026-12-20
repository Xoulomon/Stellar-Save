/**
 * Centralized formatting utilities — Issue #2205
 *
 * Single source of truth for number, XLM/stroops, percentage, date, and
 * address formatting in the frontend.  Import from here instead of writing
 * local toFixed / Intl calls in components.
 *
 * Usage:
 *   import { formatXlm, formatPercentage, formatRelativeTime, formatBytes } from '@/utils/formatters';
 */

// ── Constants ─────────────────────────────────────────────────────────────────

export const STROOPS_PER_XLM = 10_000_000;

// ── XLM / Stroops ─────────────────────────────────────────────────────────────

/**
 * Convert stroops to a locale-formatted XLM string.
 * @example formatXlm(10_000_000n) // "1 XLM"
 * @example formatXlm(12_345_678)  // "1.23 XLM"
 */
export function formatXlm(stroops: number | bigint, decimals = 2): string {
  const xlm = Number(stroops) / STROOPS_PER_XLM;
  return `${xlm.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  })} XLM`;
}

/**
 * Format a plain XLM amount (not stroops) for display.
 * @example formatXlmAmount(1234.5) // "1,234.5 XLM"
 */
export function formatXlmAmount(amount: number, decimals = 2): string {
  return `${amount.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  })} XLM`;
}

/**
 * Format a currency amount in USD.
 * @example formatUsd(99.9) // "$99.90"
 */
export function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

// ── Numbers ───────────────────────────────────────────────────────────────────

/**
 * Format a percentage value.
 * @example formatPercentage(50.555)      // "50.6%"
 * @example formatPercentage(100, 0)      // "100%"
 */
export function formatPercentage(value: number, fractionDigits = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(fractionDigits)}%`;
}

/**
 * Format a progress value clamped to [0, 100].
 * @example formatProgress(33.333)  // "33.3%"
 */
export function formatProgress(value: number, fractionDigits = 1): string {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return formatPercentage(clamped, fractionDigits);
}

/**
 * Format bytes into a human-readable KB/B string.
 * @example formatBytes(1536) // "1.5 KB"
 * @example formatBytes(512)  // "512 B"
 */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

/**
 * Format a duration in hours into a human-readable string.
 * @example formatDurationHours(36)  // "1.5 days"
 * @example formatDurationHours(2)   // "2.0 hours"
 */
export function formatDurationHours(hours: number): string {
  if (hours <= 0) return '0 hours';
  if (hours >= 24) return `${(hours / 24).toFixed(1)} days`;
  return `${hours.toFixed(1)} hours`;
}

// ── Dates ─────────────────────────────────────────────────────────────────────

/**
 * Format a date as a short absolute string: "Jan 5, 2025".
 * Returns "—" for null/undefined inputs.
 */
export function formatShortDate(date: Date | string | number | null | undefined): string {
  if (!date) return '—';
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Format a timestamp as a relative human-readable string.
 * Falls back to an absolute date for timestamps older than 7 days.
 *
 * @example formatRelativeTime(Date.now() - 30_000)  // "30s ago"
 * @example formatRelativeTime(Date.now() - 90_000)  // "1m ago"
 */
export function formatRelativeTime(timestampMs: number | Date): string {
  const ms = typeof timestampMs === 'number' ? timestampMs : timestampMs.getTime();
  const diffMs = Date.now() - ms;
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSecs < 10) return 'Just now';
  if (diffSecs < 60) return `${diffSecs}s ago`;
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

/**
 * Format a date range: "Jan 1, 2025 - Feb 1, 2025".
 */
export function formatDateRange(
  start: Date | string | number,
  end: Date | string | number
): string {
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const s = start instanceof Date ? start : new Date(start);
  const e = end instanceof Date ? end : new Date(end);
  return `${fmt(s)} - ${fmt(e)}`;
}

// ── Addresses ─────────────────────────────────────────────────────────────────

/**
 * Truncate a Stellar public key to "GABCDE...WXYZ".
 * Returns "Unknown" for empty/falsy inputs.
 */
export function formatShortAddress(address: string, prefixLen = 6, suffixLen = 4): string {
  if (!address) return 'Unknown';
  if (address.length <= prefixLen + suffixLen) return address;
  return `${address.slice(0, prefixLen)}…${address.slice(-suffixLen)}`;
}
