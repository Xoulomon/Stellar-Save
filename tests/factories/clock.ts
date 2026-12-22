/**
 * Deterministic fake clock utility for tests (Issue #2291).
 *
 * Wraps the shared time-mocking engine in `tests/utils/time.ts` with an
 * ergonomic `FakeClock` handle suitable for factories and unit/integration
 * tests so no test depends on wall-clock `Date.now()`.
 */

import {
  advanceTime,
  advanceTimeTo,
  createDeterministicClock,
  getMockTime,
  getMockTimestamp,
  resetMockTime,
  setMockTime,
  withMockTime,
} from '../utils/time';

import type { MockClock } from '../utils/time';

export const DEFAULT_CLOCK_EPOCH = '2026-01-01T00:00:00.000Z';

export interface FakeClock extends MockClock {
  /** Return the current mocked instant as an ISO-8601 string. */
  iso(): string;
  /** Advance time by `seconds` seconds and return the new timestamp (ms). */
  advanceSeconds(seconds: number): number;
  /** Advance time by `days` days and return the new timestamp (ms). */
  advanceDays(days: number): number;
  /**
   * Bind this clock to `global.Date` (`Date.now()` & `new Date()`).
   * Returns a cleanup function that restores the real system clock.
   */
  install(): () => void;
}

/**
 * Create a deterministic `FakeClock` starting at `initialTime`
 * (defaults to `2026-01-01T00:00:00.000Z`).
 */
export function createFakeClock(
  initialTime: string | number | Date = DEFAULT_CLOCK_EPOCH
): FakeClock {
  let inner: MockClock = createDeterministicClock(initialTime);
  let installed = false;

  const clock: FakeClock = {
    now() {
      return inner.now();
    },
    timestamp() {
      return inner.timestamp();
    },
    iso() {
      return inner.now().toISOString();
    },
    advance(ms: number) {
      inner.advance(ms);
    },
    advanceSeconds(seconds: number) {
      if (typeof seconds !== 'number' || seconds < 0 || !Number.isFinite(seconds)) {
        throw new Error('Advance seconds must be a non-negative finite number');
      }
      inner.advance(seconds * 1_000);
      return inner.timestamp();
    },
    advanceDays(days: number) {
      if (typeof days !== 'number' || days < 0 || !Number.isFinite(days)) {
        throw new Error('Advance days must be a non-negative finite number');
      }
      inner.advance(days * 86_400_000);
      return inner.timestamp();
    },
    setTime(target: string | number | Date) {
      inner.setTime(target);
    },
    install() {
      inner = setMockTime(inner.timestamp());
      installed = true;
      return () => {
        clock.restore();
      };
    },
    restore() {
      if (installed) {
        resetMockTime();
        installed = false;
      } else {
        inner.restore();
      }
    },
  };

  return clock;
}

/**
 * Execute `fn` with a deterministic `FakeClock` installed on `global.Date`,
 * automatically restoring the real clock even if `fn` throws or rejects.
 */
export async function withFakeClock<T>(
  initialTime: string | number | Date,
  fn: (clock: FakeClock) => Promise<T> | T
): Promise<T> {
  const clock = createFakeClock(initialTime);
  const restore = clock.install();
  try {
    return await fn(clock);
  } finally {
    restore();
  }
}

export {
  advanceTime,
  advanceTimeTo,
  createDeterministicClock,
  getMockTime,
  getMockTimestamp,
  resetMockTime,
  setMockTime,
  withMockTime,
};
export type { MockClock };
