import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_CLOCK_EPOCH,
  createAdminUser,
  createContribution,
  createContributionsForCycle,
  createDeterministicContext,
  createFakeClock,
  createGroup,
  createGroupWithMembers,
  createGroups,
  createMissedContribution,
  createSeededRng,
  createUser,
  createUserInGroups,
  hashSeed,
  installSeededMathRandom,
  resetFactorySequences,
  resetMockTime,
  withFakeClock,
  withSeededMathRandom,
} from './index';

describe('Deterministic test factories & helpers (#2291)', () => {
  afterEach(() => {
    resetMockTime();
    resetFactorySequences();
  });

  describe('createFakeClock & withFakeClock', () => {
    it('starts at the default deterministic epoch and advances predictably', () => {
      const clock = createFakeClock();
      expect(clock.iso()).toBe(DEFAULT_CLOCK_EPOCH);
      expect(clock.timestamp()).toBe(Date.parse(DEFAULT_CLOCK_EPOCH));

      clock.advance(2_500);
      expect(clock.iso()).toBe('2026-01-01T00:00:02.500Z');

      const afterSec = clock.advanceSeconds(30);
      expect(afterSec).toBe(Date.parse('2026-01-01T00:00:32.500Z'));

      const afterDays = clock.advanceDays(2);
      expect(afterDays).toBe(Date.parse('2026-01-03T00:00:32.500Z'));

      clock.setTime('2026-06-15T12:00:00.000Z');
      expect(clock.iso()).toBe('2026-06-15T12:00:00.000Z');
      expect(clock.now().toISOString()).toBe('2026-06-15T12:00:00.000Z');
    });

    it('installs onto global Date and restores cleanly via returned cleanup or restore()', () => {
      const clock = createFakeClock('2026-03-10T08:00:00.000Z');
      const restore = clock.install();

      try {
        expect(Date.now()).toBe(Date.parse('2026-03-10T08:00:00.000Z'));
        expect(new Date().toISOString()).toBe('2026-03-10T08:00:00.000Z');

        clock.advanceSeconds(60);
        expect(Date.now()).toBe(Date.parse('2026-03-10T08:01:00.000Z'));

        clock.setTime('2026-03-10T09:00:00.000Z');
        expect(Date.now()).toBe(Date.parse('2026-03-10T09:00:00.000Z'));
      } finally {
        restore();
      }

      // Calling restore when already uninstalled is a safe no-op
      clock.restore();

      // Re-install and explicitly call restore()
      clock.install();
      expect(Date.now()).toBe(Date.parse('2026-03-10T09:00:00.000Z'));
      clock.restore();

      // Real Date.now() is restored
      expect(Date.now()).not.toBe(Date.parse('2026-03-10T09:00:00.000Z'));
    });

    it('rejects negative or non-finite advance intervals', () => {
      const clock = createFakeClock();
      expect(() => clock.advance(-1)).toThrow();
      expect(() => clock.advanceSeconds(-5)).toThrow();
      expect(() => clock.advanceDays(Number.NaN)).toThrow();
      expect(() => clock.advanceDays(Number.POSITIVE_INFINITY)).toThrow();
    });

    it('supports scoped withFakeClock and restores even on throw', async () => {
      const result = await withFakeClock('2026-05-01T00:00:00.000Z', (clock) => {
        expect(Date.now()).toBe(Date.parse('2026-05-01T00:00:00.000Z'));
        clock.advanceDays(1);
        return Date.now();
      });
      expect(result).toBe(Date.parse('2026-05-02T00:00:00.000Z'));

      await expect(
        withFakeClock('2026-05-01T00:00:00.000Z', () => {
          throw new Error('boom');
        })
      ).rejects.toThrow('boom');
      expect(Date.now()).not.toBe(Date.parse('2026-05-01T00:00:00.000Z'));
    });
  });

  describe('createSeededRng & Math.random helpers', () => {
    it('produces identical sequences for identical numeric or string seeds', () => {
      const rngA = createSeededRng('escrow-payout-suite');
      const rngB = createSeededRng('escrow-payout-suite');
      const rngC = createSeededRng('different-suite');

      const seqA = Array.from({ length: 10 }, () => rngA.next());
      const seqB = Array.from({ length: 10 }, () => rngB.next());
      const seqC = Array.from({ length: 10 }, () => rngC.next());

      expect(seqA).toEqual(seqB);
      expect(seqA).not.toEqual(seqC);
      expect(hashSeed('abc')).toBe(hashSeed('abc'));
      expect(hashSeed('abc')).not.toBe(hashSeed('abd'));

      rngA.reset();
      expect(rngA.next()).toBe(seqA[0]);
    });

    it('generates bounded ints, floats, booleans, picks, shuffles, hex, bytes, and Stellar addresses', () => {
      const rng = createSeededRng(42);

      for (let i = 0; i < 50; i += 1) {
        const n = rng.int(10, 20);
        expect(Number.isInteger(n)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(10);
        expect(n).toBeLessThanOrEqual(20);
      }

      const f = rng.float(1, 2, 3);
      expect(f).toBeGreaterThanOrEqual(1);
      expect(f).toBeLessThanOrEqual(2);

      expect(rng.bool(1)).toBe(true);
      expect(rng.bool(0)).toBe(false);

      const items = ['a', 'b', 'c', 'd'] as const;
      expect(items).toContain(rng.pick(items));

      const shuffled = rng.shuffle(items);
      expect(shuffled).toHaveLength(items.length);
      expect([...shuffled].sort()).toEqual([...items].sort());
      // Original array was not mutated
      expect(items).toEqual(['a', 'b', 'c', 'd']);

      const hexStr = rng.hex(16);
      expect(hexStr).toMatch(/^[0-9a-f]{16}$/);

      const rawBytes = rng.bytes(12);
      expect(rawBytes).toBeInstanceOf(Uint8Array);
      expect(rawBytes).toHaveLength(12);

      const addr = rng.stellarAddress();
      expect(addr).toMatch(/^G[A-Z2-7]{55}$/);
    });

    it('validates invalid bounds and empty arrays', () => {
      expect(() => createSeededRng(Number.NaN)).toThrow();
      const rng = createSeededRng(1);
      expect(() => rng.int(5, 2)).toThrow();
      expect(() => rng.int(1.5, 5)).toThrow();
      expect(() => rng.float(5, 2)).toThrow();
      expect(() => rng.float(1, 2, -1)).toThrow();
      expect(() => rng.bool(1.5)).toThrow();
      expect(() => rng.pick([])).toThrow();
      expect(() => rng.hex(-1)).toThrow();
      expect(() => rng.bytes(-1)).toThrow();
    });

    it('installs and restores deterministic Math.random', async () => {
      const original = Math.random;
      const restore = installSeededMathRandom(99);
      const firstRun = [Math.random(), Math.random(), Math.random()];
      restore();
      expect(Math.random).toBe(original);

      const secondRun = await withSeededMathRandom(99, () => [
        Math.random(),
        Math.random(),
        Math.random(),
      ]);
      expect(secondRun).toEqual(firstRun);
      expect(Math.random).toBe(original);
    });
  });

  describe('createDeterministicContext & entity factories', () => {
    it('creates reproducible fixtures and resets cleanly', () => {
      const ctx = createDeterministicContext({ seed: 123, now: '2026-02-01T00:00:00.000Z' });
      const u1 = createUser({
        createdAt: ctx.clock.iso(),
        walletAddress: ctx.rng.stellarAddress(),
      });
      const g1 = createGroup({ createdAt: ctx.clock.iso() });
      const c1 = createContribution({ userId: u1.id, groupId: g1.id, txHash: ctx.rng.hex(64) });

      ctx.clock.advanceDays(5);
      ctx.reset();

      const u2 = createUser({
        createdAt: ctx.clock.iso(),
        walletAddress: ctx.rng.stellarAddress(),
      });
      const g2 = createGroup({ createdAt: ctx.clock.iso() });
      const c2 = createContribution({ userId: u2.id, groupId: g2.id, txHash: ctx.rng.hex(64) });

      expect(u2).toEqual(u1);
      expect(g2).toEqual(g1);
      expect(c2).toEqual(c1);
    });

    it('covers user, group, and contribution convenience factories', () => {
      const admin = createAdminUser();
      expect(admin.role).toBe('admin');

      const member = createUserInGroups(['group-1', 'group-2']);
      expect(member.groupIds).toEqual(['group-1', 'group-2']);

      const grouped = createGroupWithMembers([admin.id, member.id]);
      expect(grouped.memberIds).toEqual([admin.id, member.id]);

      const batch = createGroups(2, { status: 'paused' });
      expect(batch).toHaveLength(2);
      expect(batch.every((g) => g.status === 'paused')).toBe(true);

      const cycleContribs = createContributionsForCycle(grouped.id, 3, [admin.id, member.id]);
      expect(cycleContribs).toHaveLength(2);
      expect(cycleContribs[0]?.cycleNumber).toBe(3);

      const missed = createMissedContribution({ userId: member.id });
      expect(missed.status).toBe('missed');
    });
  });

  describe('Unified ESLint configuration invariants (#2293)', () => {
    const repoRoot = path.resolve(__dirname, '../..');

    it('every workspace ESLint config extends eslint.config.base.js and no legacy .eslintrc files exist', () => {
      const workspaceConfigs = [
        'eslint.config.mjs',
        'backend/eslint.config.mjs',
        'frontend/eslint.config.js',
        'mobile/eslint.config.js',
        'packages/design-tokens/eslint.config.mjs',
        'packages/events-schema/eslint.config.mjs',
        'packages/sdk/eslint.config.mjs',
        'packages/shared-utils/eslint.config.mjs',
        'packages/types/eslint.config.mjs',
      ];

      for (const relPath of workspaceConfigs) {
        const fullPath = path.join(repoRoot, relPath);
        expect(fs.existsSync(fullPath)).toBe(true);
        const content = fs.readFileSync(fullPath, 'utf8');
        expect(content).toContain('eslint.config.base.js');
      }

      // Legacy backend/.eslintrc.js must be removed
      expect(fs.existsSync(path.join(repoRoot, 'backend/.eslintrc.js'))).toBe(false);
    });
  });
});
