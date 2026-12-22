/**
 * GraphQL DataLoader Tests
 * 
 * Tests for DataLoader integration, shared resolver helpers, and query optimization.
 * Ensures N+1 query problem is solved and batching works correctly.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createGroupLoader,
  createMemberLoader,
  createMemberByAddressLoader,
  createGroupsByMemberLoader,
  createTransactionsByGroupLoader,
  createTransactionsByMemberLoader,
  createGraphQLContext,
  normalizePaginationParams,
} from '../graphql/resolvers/shared';
import { mockGroups, mockMembers, mockTransactions } from '../fixtures/mock_data';

describe('GraphQL Shared Helpers', () => {
  describe('normalizePaginationParams', () => {
    it('should apply default values when not provided', () => {
      const params = normalizePaginationParams();
      expect(params.limit).toBe(20);
      expect(params.offset).toBe(0);
    });

    it('should respect provided limit and offset', () => {
      const params = normalizePaginationParams(50, 100);
      expect(params.limit).toBe(50);
      expect(params.offset).toBe(100);
    });

    it('should enforce maximum limit', () => {
      const params = normalizePaginationParams(500, 0, 100);
      expect(params.limit).toBe(100);
    });

    it('should enforce minimum limit of 1', () => {
      const params = normalizePaginationParams(0, 0);
      expect(params.limit).toBe(1);

      const params2 = normalizePaginationParams(-5, 0);
      expect(params2.limit).toBe(1);
    });

    it('should enforce non-negative offset', () => {
      const params = normalizePaginationParams(20, -10);
      expect(params.offset).toBe(0);
    });

    it('should use custom max limit', () => {
      const params = normalizePaginationParams(200, 0, 150);
      expect(params.limit).toBe(150);
    });
  });
});

describe('DataLoader Factories', () => {
  describe('createGroupLoader', () => {
    it('should batch load multiple groups by ID', async () => {
      const loader = createGroupLoader();
      const ids = mockGroups.slice(0, 3).map((g) => g.id);

      const results = await Promise.all(ids.map((id) => loader.load(id)));

      expect(results).toHaveLength(3);
      results.forEach((group, idx) => {
        expect(group).not.toBeNull();
        expect(group?.id).toBe(ids[idx]);
      });
    });

    it('should return null for non-existent group ID', async () => {
      const loader = createGroupLoader();
      const result = await loader.load('non-existent-id');

      expect(result).toBeNull();
    });

    it('should cache results within the same loader instance', async () => {
      const loader = createGroupLoader();
      const id = mockGroups[0].id;

      const result1 = await loader.load(id);
      const result2 = await loader.load(id);

      expect(result1).toBe(result2); // Same reference due to caching
    });

    it('should handle duplicate IDs in batch', async () => {
      const loader = createGroupLoader();
      const id = mockGroups[0].id;

      const results = await Promise.all([loader.load(id), loader.load(id), loader.load(id)]);

      expect(results).toHaveLength(3);
      expect(results[0]).toBe(results[1]);
      expect(results[1]).toBe(results[2]);
    });
  });

  describe('createMemberLoader', () => {
    it('should batch load multiple members by ID', async () => {
      const loader = createMemberLoader();
      const ids = mockMembers.slice(0, 3).map((m) => m.id);

      const results = await Promise.all(ids.map((id) => loader.load(id)));

      expect(results).toHaveLength(3);
      results.forEach((member, idx) => {
        expect(member).not.toBeNull();
        expect(member?.id).toBe(ids[idx]);
      });
    });

    it('should return null for non-existent member ID', async () => {
      const loader = createMemberLoader();
      const result = await loader.load('non-existent-id');

      expect(result).toBeNull();
    });

    it('should cache member lookups', async () => {
      const loader = createMemberLoader();
      const id = mockMembers[0].id;

      const result1 = await loader.load(id);
      const result2 = await loader.load(id);

      expect(result1).toBe(result2);
    });
  });

  describe('createMemberByAddressLoader', () => {
    it('should batch load members by wallet address', async () => {
      const loader = createMemberByAddressLoader();
      const addresses = mockMembers.slice(0, 3).map((m) => m.address);

      const results = await Promise.all(addresses.map((addr) => loader.load(addr)));

      expect(results).toHaveLength(3);
      results.forEach((member, idx) => {
        expect(member).not.toBeNull();
        expect(member?.address).toBe(addresses[idx]);
      });
    });

    it('should return null for non-existent address', async () => {
      const loader = createMemberByAddressLoader();
      const result = await loader.load('GNON-EXISTENT-ADDRESS');

      expect(result).toBeNull();
    });
  });

  describe('createGroupsByMemberLoader', () => {
    it('should batch load groups for multiple members', async () => {
      const loader = createGroupsByMemberLoader();
      const memberIds = mockMembers.slice(0, 2).map((m) => m.id);

      const results = await Promise.all(memberIds.map((id) => loader.load(id)));

      expect(results).toHaveLength(2);
      results.forEach((groups) => {
        expect(Array.isArray(groups)).toBe(true);
      });
    });

    it('should return empty array for member with no groups', async () => {
      const loader = createGroupsByMemberLoader();
      const result = await loader.load('non-existent-member');

      expect(result).toEqual([]);
    });

    it('should return correct groups for member', async () => {
      const loader = createGroupsByMemberLoader();
      const member = mockMembers[0];
      const result = await loader.load(member.id);

      expect(result.length).toBeGreaterThanOrEqual(0);
      result.forEach((group) => {
        expect(member.groupIds).toContain(group.id);
      });
    });
  });

  describe('createTransactionsByGroupLoader', () => {
    it('should batch load transactions for multiple groups', async () => {
      const loader = createTransactionsByGroupLoader();
      const groupIds = mockGroups.slice(0, 2).map((g) => g.id);

      const results = await Promise.all(groupIds.map((id) => loader.load(id)));

      expect(results).toHaveLength(2);
      results.forEach((transactions) => {
        expect(Array.isArray(transactions)).toBe(true);
      });
    });

    it('should return empty array for group with no transactions', async () => {
      const loader = createTransactionsByGroupLoader();
      const result = await loader.load('non-existent-group');

      expect(result).toEqual([]);
    });

    it('should return only transactions for specified group', async () => {
      const loader = createTransactionsByGroupLoader();
      const groupId = mockGroups[0].id;
      const result = await loader.load(groupId);

      result.forEach((tx) => {
        expect(tx.groupId).toBe(groupId);
      });
    });
  });

  describe('createTransactionsByMemberLoader', () => {
    it('should batch load transactions for multiple members', async () => {
      const loader = createTransactionsByMemberLoader();
      const addresses = mockMembers.slice(0, 2).map((m) => m.address);

      const results = await Promise.all(addresses.map((addr) => loader.load(addr)));

      expect(results).toHaveLength(2);
      results.forEach((transactions) => {
        expect(Array.isArray(transactions)).toBe(true);
      });
    });

    it('should return empty array for member with no transactions', async () => {
      const loader = createTransactionsByMemberLoader();
      const result = await loader.load('non-existent-address');

      expect(result).toEqual([]);
    });

    it('should return only transactions for specified member', async () => {
      const loader = createTransactionsByMemberLoader();
      const address = mockMembers[0].address;
      const result = await loader.load(address);

      result.forEach((tx) => {
        expect(tx.memberAddress).toBe(address);
      });
    });
  });
});

describe('GraphQL Context Factory', () => {
  it('should create context with all required loaders', () => {
    const context = createGraphQLContext();

    expect(context.loaders).toBeDefined();
    expect(context.loaders.groupLoader).toBeDefined();
    expect(context.loaders.memberLoader).toBeDefined();
    expect(context.loaders.memberByAddressLoader).toBeDefined();
    expect(context.loaders.groupsByMemberLoader).toBeDefined();
    expect(context.loaders.transactionsByGroupLoader).toBeDefined();
    expect(context.loaders.transactionsByMemberLoader).toBeDefined();
  });

  it('should create fresh loaders for each context', () => {
    const context1 = createGraphQLContext();
    const context2 = createGraphQLContext();

    expect(context1.loaders.groupLoader).not.toBe(context2.loaders.groupLoader);
    expect(context1.loaders.memberLoader).not.toBe(context2.loaders.memberLoader);
  });

  it('should allow independent caching per context', async () => {
    const context1 = createGraphQLContext();
    const context2 = createGraphQLContext();
    const id = mockGroups[0].id;

    const result1 = await context1.loaders.groupLoader.load(id);
    const result2 = await context2.loaders.groupLoader.load(id);

    // Both should return the same data but be independent instances
    expect(result1?.id).toBe(result2?.id);
    expect(context1.loaders.groupLoader).not.toBe(context2.loaders.groupLoader);
  });
});

describe('DataLoader Performance Benefits', () => {
  it('should batch multiple loads into single execution', async () => {
    const loader = createGroupLoader();
    let executionCount = 0;

    // Track batch executions by wrapping the loader
    const batchLoadFn = loader['batchLoadFn'];
    loader['batchLoadFn'] = async (...args: unknown[]) => {
      executionCount++;
      return batchLoadFn.call(loader, ...args);
    };

    const ids = mockGroups.slice(0, 5).map((g) => g.id);

    // Load all in parallel - should batch into single execution
    await Promise.all(ids.map((id) => loader.load(id)));

    // Due to batching, should execute once (or minimal times) instead of 5 times
    expect(executionCount).toBeLessThanOrEqual(2);
  });

  it('should eliminate redundant loads through caching', async () => {
    const loader = createMemberLoader();
    const id = mockMembers[0].id;

    // Load same ID multiple times
    const results = await Promise.all([
      loader.load(id),
      loader.load(id),
      loader.load(id),
      loader.load(id),
      loader.load(id),
    ]);

    // All should return same cached instance
    expect(results[0]).toBe(results[1]);
    expect(results[1]).toBe(results[2]);
    expect(results[2]).toBe(results[3]);
    expect(results[3]).toBe(results[4]);
  });
});

describe('Integration with Resolvers', () => {
  it('should work with group resolver pattern', async () => {
    const context = createGraphQLContext();
    const group = mockGroups[0];

    // Simulate resolver loading transactions
    const transactions = await context.loaders.transactionsByGroupLoader.load(group.id);

    expect(Array.isArray(transactions)).toBe(true);
    transactions.forEach((tx) => {
      expect(tx.groupId).toBe(group.id);
    });
  });

  it('should work with member resolver pattern', async () => {
    const context = createGraphQLContext();
    const member = mockMembers[0];

    // Simulate resolver loading groups
    const groups = await context.loaders.groupsByMemberLoader.load(member.id);

    expect(Array.isArray(groups)).toBe(true);
    groups.forEach((group) => {
      expect(member.groupIds).toContain(group.id);
    });
  });

  it('should work with transaction resolver pattern', async () => {
    const context = createGraphQLContext();
    const transaction = mockTransactions[0];

    // Simulate resolver loading related group and member
    const [group, member] = await Promise.all([
      context.loaders.groupLoader.load(transaction.groupId),
      context.loaders.memberByAddressLoader.load(transaction.memberAddress),
    ]);

    expect(group?.id).toBe(transaction.groupId);
    expect(member?.address).toBe(transaction.memberAddress);
  });
});
