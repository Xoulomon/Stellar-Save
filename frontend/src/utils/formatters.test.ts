/**
 * Unit tests for centralized formatters — Issue #2205
 * Target: 95%+ branch coverage.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import {
  STROOPS_PER_XLM,
  formatXlm,
  formatXlmAmount,
  formatUsd,
  formatPercentage,
  formatProgress,
  formatBytes,
  formatDurationHours,
  formatShortDate,
  formatRelativeTime,
  formatDateRange,
  formatShortAddress,
} from './formatters';

// ── formatXlm ─────────────────────────────────────────────────────────────────

describe('formatXlm', () => {
  it('converts 1 XLM in stroops to "1 XLM"', () => {
    expect(formatXlm(STROOPS_PER_XLM)).toBe('1 XLM');
  });

  it('handles bigint input', () => {
    expect(formatXlm(BigInt(STROOPS_PER_XLM))).toBe('1 XLM');
  });

  it('rounds to 2 decimal places by default', () => {
    // 12_345_678 stroops = 1.2345678 XLM → "1.23 XLM"
    expect(formatXlm(12_345_678)).toBe('1.23 XLM');
  });

  it('respects custom decimal count', () => {
    expect(formatXlm(STROOPS_PER_XLM, 0)).toBe('1 XLM');
  });

  it('formats zero stroops', () => {
    expect(formatXlm(0)).toBe('0 XLM');
  });

  it('formats large amounts with locale separators', () => {
    // 10_000 XLM
    const result = formatXlm(10_000 * STROOPS_PER_XLM);
    expect(result).toContain('XLM');
    expect(result).toContain('10');
  });
});

// ── formatXlmAmount ───────────────────────────────────────────────────────────

describe('formatXlmAmount', () => {
  it('formats 100 as "100 XLM"', () => {
    expect(formatXlmAmount(100)).toBe('100 XLM');
  });

  it('formats fractional amounts', () => {
    expect(formatXlmAmount(1.5)).toBe('1.5 XLM');
  });

  it('formats zero', () => {
    expect(formatXlmAmount(0)).toBe('0 XLM');
  });

  it('rounds to specified decimals', () => {
    expect(formatXlmAmount(1.999, 1)).toBe('2 XLM');
  });
});

// ── formatUsd ─────────────────────────────────────────────────────────────────

describe('formatUsd', () => {
  it('formats 99.9 as "$99.90"', () => {
    expect(formatUsd(99.9)).toBe('$99.90');
  });

  it('formats zero as "$0.00"', () => {
    expect(formatUsd(0)).toBe('$0.00');
  });

  it('formats negative values', () => {
    expect(formatUsd(-10)).toContain('10.00');
  });

  it('formats large amounts', () => {
    const result = formatUsd(1_000_000);
    expect(result).toContain('1');
    expect(result).toContain('000');
  });
});

// ── formatPercentage ──────────────────────────────────────────────────────────

describe('formatPercentage', () => {
  it('formats 50.555 as "50.6%"', () => {
    expect(formatPercentage(50.555)).toBe('50.6%');
  });

  it('formats with 0 decimal places', () => {
    expect(formatPercentage(100, 0)).toBe('100%');
  });

  it('defaults NaN to 0%', () => {
    expect(formatPercentage(NaN)).toBe('0.0%');
  });

  it('defaults Infinity to 0%', () => {
    expect(formatPercentage(Infinity)).toBe('0.0%');
  });

  it('formats zero', () => {
    expect(formatPercentage(0)).toBe('0.0%');
  });
});

// ── formatProgress ────────────────────────────────────────────────────────────

describe('formatProgress', () => {
  it('clamps values above 100', () => {
    expect(formatProgress(150)).toBe('100.0%');
  });

  it('clamps values below 0', () => {
    expect(formatProgress(-10)).toBe('0.0%');
  });

  it('formats valid percentage', () => {
    expect(formatProgress(33.333)).toBe('33.3%');
  });

  it('formats 0 decimal places', () => {
    expect(formatProgress(50, 0)).toBe('50%');
  });
});

// ── formatBytes ───────────────────────────────────────────────────────────────

describe('formatBytes', () => {
  it('formats bytes below 1024 as "B"', () => {
    expect(formatBytes(512)).toBe('512 B');
  });

  it('formats exactly 1024 as "1.0 KB"', () => {
    expect(formatBytes(1024)).toBe('1.0 KB');
  });

  it('formats 1536 as "1.5 KB"', () => {
    expect(formatBytes(1536)).toBe('1.5 KB');
  });

  it('formats zero', () => {
    expect(formatBytes(0)).toBe('0 B');
  });
});

// ── formatDurationHours ───────────────────────────────────────────────────────

describe('formatDurationHours', () => {
  it('returns "0 hours" for zero', () => {
    expect(formatDurationHours(0)).toBe('0 hours');
  });

  it('returns hours for < 24', () => {
    expect(formatDurationHours(2)).toBe('2.0 hours');
  });

  it('returns days for >= 24', () => {
    expect(formatDurationHours(48)).toBe('2.0 days');
  });

  it('rounds fractional days', () => {
    expect(formatDurationHours(36)).toBe('1.5 days');
  });

  it('returns "0 hours" for negative', () => {
    expect(formatDurationHours(-5)).toBe('0 hours');
  });
});

// ── formatShortDate ───────────────────────────────────────────────────────────

describe('formatShortDate', () => {
  it('returns "—" for null', () => {
    expect(formatShortDate(null)).toBe('—');
  });

  it('returns "—" for undefined', () => {
    expect(formatShortDate(undefined)).toBe('—');
  });

  it('formats a Date object', () => {
    const result = formatShortDate(new Date('2025-01-05T12:00:00Z'));
    expect(result).toMatch(/Jan/i);
    expect(result).toContain('5');
    expect(result).toContain('2025');
  });

  it('formats a date string', () => {
    const result = formatShortDate('2025-06-15');
    expect(result).toMatch(/Jun/i);
    expect(result).toContain('2025');
  });

  it('formats a timestamp number', () => {
    const result = formatShortDate(new Date('2025-01-01').getTime());
    expect(result).toContain('2025');
  });

  it('returns "—" for invalid date string', () => {
    expect(formatShortDate('not-a-date')).toBe('—');
  });
});

// ── formatRelativeTime ────────────────────────────────────────────────────────

describe('formatRelativeTime', () => {
  let now: number;

  beforeEach(() => {
    now = Date.now();
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns "Just now" for < 10 seconds ago', () => {
    expect(formatRelativeTime(now - 5_000)).toBe('Just now');
  });

  it('returns seconds for 10–59 seconds ago', () => {
    expect(formatRelativeTime(now - 30_000)).toBe('30s ago');
  });

  it('returns minutes for 1–59 minutes ago', () => {
    expect(formatRelativeTime(now - 90_000)).toBe('1m ago');
  });

  it('returns hours for 1–23 hours ago', () => {
    expect(formatRelativeTime(now - 2 * 60 * 60_000)).toBe('2h ago');
  });

  it('returns days for 1–6 days ago', () => {
    expect(formatRelativeTime(now - 3 * 24 * 60 * 60_000)).toBe('3d ago');
  });

  it('returns formatted date for >= 7 days ago', () => {
    const result = formatRelativeTime(now - 10 * 24 * 60 * 60_000);
    // Should be an absolute date string, not "Xd ago"
    expect(result).not.toMatch(/^\d+d ago$/);
  });

  it('accepts a Date object', () => {
    expect(formatRelativeTime(new Date(now - 5_000))).toBe('Just now');
  });
});

// ── formatDateRange ───────────────────────────────────────────────────────────

describe('formatDateRange', () => {
  it('formats a date range string', () => {
    const result = formatDateRange('2025-01-01', '2025-02-01');
    expect(result).toMatch(/Jan/i);
    expect(result).toMatch(/Feb/i);
    expect(result).toContain(' - ');
  });

  it('works with Date objects', () => {
    const start = new Date('2025-03-01');
    const end = new Date('2025-04-01');
    const result = formatDateRange(start, end);
    expect(result).toMatch(/Mar/i);
    expect(result).toMatch(/Apr/i);
  });
});

// ── formatShortAddress ────────────────────────────────────────────────────────

describe('formatShortAddress', () => {
  const addr = 'GABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDE';

  it('truncates long address', () => {
    const result = formatShortAddress(addr);
    expect(result).toBe(`${addr.slice(0, 6)}…${addr.slice(-4)}`);
  });

  it('returns "Unknown" for empty string', () => {
    expect(formatShortAddress('')).toBe('Unknown');
  });

  it('returns address unchanged if shorter than prefix + suffix', () => {
    expect(formatShortAddress('GABCD', 6, 4)).toBe('GABCD');
  });

  it('respects custom prefix and suffix lengths', () => {
    const result = formatShortAddress(addr, 4, 2);
    expect(result).toBe(`${addr.slice(0, 4)}…${addr.slice(-2)}`);
  });
});
