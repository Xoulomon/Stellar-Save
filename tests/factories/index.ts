/**
 * Shared test factories — users, groups, and contributions.
 *
 * Single source of truth for fixture creation across the entire test suite.
 * Every factory accepts an optional `overrides` object shallow-merged over the
 * defaults so call sites remain backwards compatible as the schema evolves.
 *
 * Usage:
 *   import { createUser, createGroup, createContribution } from '../../tests/factories';
 *
 * Reset sequences in `beforeEach` to keep tests deterministic:
 *   import { resetFactorySequences } from '../../tests/factories';
 *   beforeEach(resetFactorySequences);
 */

import { createFakeClock, DEFAULT_CLOCK_EPOCH } from './clock';
import { createSeededRng, DEFAULT_RNG_SEED } from './rng';

import type { FakeClock } from './clock';
import type { SeededRng } from './rng';

// ── Types ─────────────────────────────────────────────────────────────────────

export type UserRole = 'admin' | 'member' | 'guest';
export type GroupStatus = 'active' | 'paused' | 'completed';
export type ContributionStatus = 'pending' | 'confirmed' | 'missed';

export interface TestUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: UserRole;
  readonly groupIds: string[];
  readonly walletAddress: string;
  readonly createdAt: string;
}

export interface TestGroup {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly memberIds: string[];
  readonly contractId: string;
  readonly status: GroupStatus;
  readonly cycleAmount: number;
  readonly createdAt: string;
}

export interface TestContribution {
  readonly id: string;
  readonly userId: string;
  readonly groupId: string;
  readonly amount: number;
  readonly cycleNumber: number;
  readonly txHash: string;
  readonly status: ContributionStatus;
  readonly createdAt: string;
}

// ── Sequences ─────────────────────────────────────────────────────────────────

let userSeq = 0;
let groupSeq = 0;
let contributionSeq = 0;

/** Reset all internal id counters so tests stay deterministic. */
export function resetFactorySequences(): void {
  userSeq = 0;
  groupSeq = 0;
  contributionSeq = 0;
}

// ── User factory ──────────────────────────────────────────────────────────────

/**
 * Build a user fixture with sensible defaults.
 * Pass `overrides` to customise any field for a specific test.
 */
export function createUser(overrides: Partial<TestUser> = {}): TestUser {
  userSeq += 1;
  return {
    id: `user-${userSeq}`,
    name: `Test User ${userSeq}`,
    email: `user${userSeq}@example.com`,
    role: 'member',
    groupIds: [],
    walletAddress: `G${'A'.repeat(54)}${String(userSeq).padStart(1, '0')}`,
    createdAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/**
 * Build a user that belongs to the given groups.
 * Convenience wrapper over `createUser` for membership scenarios.
 */
export function createUserInGroups(
  groupIds: string[],
  overrides: Partial<TestUser> = {}
): TestUser {
  return createUser({ groupIds: [...groupIds], ...overrides });
}

/**
 * Build an admin user.
 */
export function createAdminUser(overrides: Partial<TestUser> = {}): TestUser {
  return createUser({ role: 'admin', ...overrides });
}

// ── Group factory ─────────────────────────────────────────────────────────────

/**
 * Build a group fixture with sensible defaults.
 * Pass `overrides` to customise any field for a specific test.
 */
export function createGroup(overrides: Partial<TestGroup> = {}): TestGroup {
  groupSeq += 1;
  return {
    id: `group-${groupSeq}`,
    name: `Test Group ${groupSeq}`,
    description: `Description for group ${groupSeq}`,
    memberIds: [],
    contractId: `CGROUP${String(groupSeq).padStart(4, '0')}${'A'.repeat(49)}`,
    status: 'active',
    cycleAmount: 100,
    createdAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/**
 * Build a group pre-populated with the given member ids.
 * Convenience wrapper over `createGroup` for membership scenarios.
 */
export function createGroupWithMembers(
  memberIds: string[],
  overrides: Partial<TestGroup> = {}
): TestGroup {
  return createGroup({ memberIds: [...memberIds], ...overrides });
}

/**
 * Build multiple groups, applying the same overrides to each.
 */
export function createGroups(count: number, overrides: Partial<TestGroup> = {}): TestGroup[] {
  return Array.from({ length: count }, () => createGroup(overrides));
}

// ── Contribution factory ──────────────────────────────────────────────────────

/**
 * Build a contribution fixture with sensible defaults.
 * Pass `overrides` to customise any field for a specific test.
 */
export function createContribution(overrides: Partial<TestContribution> = {}): TestContribution {
  contributionSeq += 1;
  return {
    id: `contrib-${contributionSeq}`,
    userId: `user-1`,
    groupId: `group-1`,
    amount: 100,
    cycleNumber: 1,
    txHash: `tx${String(contributionSeq).padStart(8, '0')}`,
    status: 'confirmed',
    createdAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/**
 * Build a list of confirmed contributions for a given group and cycle.
 */
export function createContributionsForCycle(
  groupId: string,
  cycleNumber: number,
  memberIds: string[],
  overrides: Partial<TestContribution> = {}
): TestContribution[] {
  return memberIds.map((userId) =>
    createContribution({ userId, groupId, cycleNumber, ...overrides })
  );
}

/**
 * Build a missed contribution (status: 'missed').
 */
export function createMissedContribution(
  overrides: Partial<TestContribution> = {}
): TestContribution {
  return createContribution({ status: 'missed', ...overrides });
}

// ── Deterministic clock & seeded RNG helpers (#2291) ─────────────────────────

export {
  DEFAULT_CLOCK_EPOCH,
  advanceTime,
  advanceTimeTo,
  createDeterministicClock,
  createFakeClock,
  getMockTime,
  getMockTimestamp,
  resetMockTime,
  setMockTime,
  withFakeClock,
  withMockTime,
} from './clock';
export type { FakeClock, MockClock } from './clock';

export {
  DEFAULT_RNG_SEED,
  createSeededRng,
  hashSeed,
  installSeededMathRandom,
  withSeededMathRandom,
} from './rng';
export type { SeededRng } from './rng';

export interface DeterministicFactoryContext {
  readonly clock: FakeClock;
  readonly rng: SeededRng;
  reset(): void;
}

/**
 * Creates a combined deterministic test context bundling a `FakeClock`,
 * a `SeededRng`, and factory sequence resets.
 */
export function createDeterministicContext(
  options: {
    seed?: number | string;
    now?: string | number | Date;
  } = {}
): DeterministicFactoryContext {
  const initialNow = options.now ?? DEFAULT_CLOCK_EPOCH;
  const clock = createFakeClock(initialNow);
  const rng = createSeededRng(options.seed ?? DEFAULT_RNG_SEED);

  return {
    clock,
    rng,
    reset() {
      resetFactorySequences();
      rng.reset();
      clock.setTime(initialNow);
    },
  };
}
