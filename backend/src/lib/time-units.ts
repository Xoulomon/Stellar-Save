/**
 * Named time units. Use these instead of inline `60 * 60 * 1000`-style
 * arithmetic so the unit of every duration is visible at the call site.
 */

/** Milliseconds in one second. */
export const MS_PER_SECOND = 1_000;

/** Milliseconds in one minute. */
export const MS_PER_MINUTE = 60 * MS_PER_SECOND;

/** Milliseconds in one hour. */
export const MS_PER_HOUR = 60 * MS_PER_MINUTE;

/** Milliseconds in one day. */
export const MS_PER_DAY = 24 * MS_PER_HOUR;

/** Seconds in one hour. */
export const SECONDS_PER_HOUR = 60 * 60;

/** Seconds in one day. */
export const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR;
