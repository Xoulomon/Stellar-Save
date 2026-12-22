import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MAESTRO_GROUP_ID,
  createMaestroGroup,
  getMaestroGroup,
  joinMaestroGroup,
  listMaestroGroups,
  resetMaestroFixtures,
} from '../maestroFixtures';

describe('maestroFixtures', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));
    resetMaestroFixtures();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists initial seeded groups as defensive copies', () => {
    const first = listMaestroGroups();
    expect(first).toHaveLength(2);
    expect(first[0]?.id).toBe(MAESTRO_GROUP_ID);

    // Mutating returned object must not affect stored fixture state
    first[0]!.name = 'Mutated';
    first[0]!.createdAt.setUTCFullYear(2000);

    const fresh = getMaestroGroup(MAESTRO_GROUP_ID);
    expect(fresh?.name).toBe('Lagos Ajo Circle');
    expect(fresh?.createdAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('returns null for unknown group IDs', () => {
    expect(getMaestroGroup('999')).toBeNull();
  });

  it('creates new groups with sequential IDs and deterministic timestamps', () => {
    const id3 = createMaestroGroup({
      contributionAmount: 250_000_000n,
      cycleDuration: 604_800n,
      maxMembers: 5,
    });
    const id4 = createMaestroGroup({
      contributionAmount: 300_000_000n,
      cycleDuration: 1_209_600n,
      maxMembers: 3,
    });

    expect(id3).toBe('3');
    expect(id4).toBe('4');

    const created = getMaestroGroup('3');
    expect(created).toMatchObject({
      id: '3',
      name: 'Test Savings Group 3',
      contributionAmount: 250_000_000,
      cycleDuration: 604_800,
      maxMembers: 5,
      memberCount: 1,
      status: 'pending',
    });
    expect(created?.createdAt.toISOString()).toBe('2026-03-01T10:00:00.000Z');
  });

  it('increments memberCount on join and caps at maxMembers', () => {
    const id = createMaestroGroup({
      contributionAmount: 100_000_000n,
      cycleDuration: 86_400n,
      maxMembers: 2,
    });

    joinMaestroGroup(id);
    expect(getMaestroGroup(id)?.memberCount).toBe(2);

    // Further joins do not exceed maxMembers
    joinMaestroGroup(id);
    expect(getMaestroGroup(id)?.memberCount).toBe(2);

    // Unknown ID is a no-op
    joinMaestroGroup('does-not-exist');
    expect(getMaestroGroup(MAESTRO_GROUP_ID)?.memberCount).toBe(2);
  });

  it('resets fixture list and ID sequence cleanly', () => {
    createMaestroGroup({
      contributionAmount: 100_000_000n,
      cycleDuration: 86_400n,
      maxMembers: 4,
    });
    resetMaestroFixtures();

    expect(listMaestroGroups()).toHaveLength(2);
    const nextId = createMaestroGroup({
      contributionAmount: 100_000_000n,
      cycleDuration: 86_400n,
      maxMembers: 4,
    });
    expect(nextId).toBe('3');
  });
});
