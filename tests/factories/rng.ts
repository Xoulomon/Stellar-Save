/**
 * Deterministic seeded PRNG helper for tests (Issue #2291).
 *
 * Uses Mulberry32 with FNV-1a string seed hashing so any test can generate
 * reproducible numbers, IDs, hex hashes, shuffles, and Stellar public keys
 * without non-deterministic `Math.random()` flakiness.
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const HEX_ALPHABET = '0123456789abcdef';

export const DEFAULT_RNG_SEED = 0x57e11a45;

export interface SeededRng {
  /** Normalized unsigned 32-bit seed used to initialize this generator. */
  readonly seed: number;
  /** Uniform pseudo-random float in `[0, 1)`. */
  next(): number;
  /** Uniform pseudo-random integer in `[min, max]` inclusive. */
  int(min: number, max: number): number;
  /** Uniform pseudo-random float in `[min, max)`, optionally rounded to `decimals`. */
  float(min: number, max: number, decimals?: number): number;
  /** Pseudo-random boolean returning `true` with `probability` (default `0.5`). */
  bool(probability?: number): boolean;
  /** Pick a deterministic element from a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** Return a deterministically shuffled shallow copy of `items` (Fisher-Yates). */
  shuffle<T>(items: readonly T[]): T[];
  /** Generate a deterministic lowercase hexadecimal string of `length` chars. */
  hex(length: number): string;
  /** Generate `length` deterministic bytes (`Uint8Array`). */
  bytes(length: number): Uint8Array;
  /** Generate a deterministic 56-char `G...` Stellar address-shaped string. */
  stellarAddress(): string;
  /** Reset internal PRNG state back to the original `seed`. */
  reset(): void;
}

/** Hash an arbitrary string seed into an unsigned 32-bit integer via FNV-1a. */
export function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function normalizeSeed(seed: number | string): number {
  if (typeof seed === 'string') {
    return hashSeed(seed);
  }
  if (!Number.isFinite(seed)) {
    throw new Error('RNG seed must be a finite number or string');
  }
  return seed >>> 0;
}

/**
 * Create a deterministic Mulberry32 PRNG instance.
 * Two instances created with the same numeric or string seed always produce
 * identical sequences.
 */
export function createSeededRng(seed: number | string = DEFAULT_RNG_SEED): SeededRng {
  const initialSeed = normalizeSeed(seed);
  let state = initialSeed;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, max: number): number => {
    if (!Number.isInteger(min) || !Number.isInteger(max)) {
      throw new Error('int(min, max) requires integer bounds');
    }
    if (min > max) {
      throw new Error(`int(min, max) requires min <= max (received ${min} > ${max})`);
    }
    const span = max - min + 1;
    return min + Math.floor(next() * span);
  };

  const float = (min: number, max: number, decimals?: number): number => {
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
      throw new Error('float(min, max) requires finite bounds with min <= max');
    }
    const raw = min + next() * (max - min);
    if (decimals !== undefined) {
      if (!Number.isInteger(decimals) || decimals < 0) {
        throw new Error('decimals must be a non-negative integer');
      }
      return Number(raw.toFixed(decimals));
    }
    return raw;
  };

  const bool = (probability = 0.5): boolean => {
    if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
      throw new Error('probability must be between 0 and 1');
    }
    return next() < probability;
  };

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array');
    }
    return items[int(0, items.length - 1)] as T;
  };

  const shuffle = <T>(items: readonly T[]): T[] => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(0, i);
      const tmp = copy[i] as T;
      copy[i] = copy[j] as T;
      copy[j] = tmp;
    }
    return copy;
  };

  const hex = (length: number): string => {
    if (!Number.isInteger(length) || length < 0) {
      throw new Error('hex(length) requires a non-negative integer length');
    }
    let out = '';
    for (let i = 0; i < length; i += 1) {
      out += HEX_ALPHABET[int(0, HEX_ALPHABET.length - 1)];
    }
    return out;
  };

  const bytes = (length: number): Uint8Array => {
    if (!Number.isInteger(length) || length < 0) {
      throw new Error('bytes(length) requires a non-negative integer length');
    }
    const buf = new Uint8Array(length);
    for (let i = 0; i < length; i += 1) {
      buf[i] = int(0, 255);
    }
    return buf;
  };

  const stellarAddress = (): string => {
    let out = 'G';
    for (let i = 0; i < 55; i += 1) {
      out += BASE32_ALPHABET[int(0, BASE32_ALPHABET.length - 1)];
    }
    return out;
  };

  const reset = (): void => {
    state = initialSeed;
  };

  return {
    seed: initialSeed,
    next,
    int,
    float,
    bool,
    pick,
    shuffle,
    hex,
    bytes,
    stellarAddress,
    reset,
  };
}

/**
 * Replace `Math.random` globally with a deterministic seeded RNG.
 * Returns a restore function that puts the original `Math.random` back.
 */
export function installSeededMathRandom(seed: number | string = DEFAULT_RNG_SEED): () => void {
  const originalRandom = Math.random;
  const rng = createSeededRng(seed);
  Math.random = () => rng.next();
  return () => {
    Math.random = originalRandom;
  };
}

/**
 * Run `fn` with `Math.random` deterministically seeded, restoring the original
 * `Math.random` automatically even if `fn` throws or rejects.
 */
export async function withSeededMathRandom<T>(
  seed: number | string,
  fn: (rng: SeededRng) => Promise<T> | T
): Promise<T> {
  const originalRandom = Math.random;
  const rng = createSeededRng(seed);
  Math.random = () => rng.next();
  try {
    return await fn(rng);
  } finally {
    Math.random = originalRandom;
  }
}
