/**
 * Shared GraphQL Resolver Helpers
 * 
 * Common utilities for resolver implementations to reduce code duplication
 * and ensure consistent behavior across resolvers.
 */

import DataLoader from 'dataloader';
import { paginateArray } from '../../lib/pagination';
import { mockGroups, mockMembers, mockTransactions } from '../../fixtures/mock_data';

import type { OffsetParams } from '../../lib/pagination';
import type { Group, Member, Transaction } from '../../models';

/**
 * @deprecated Use paginateArray from lib/pagination instead.
 * This helper is kept for backward compatibility only.
 */
export const paginateResults = (items: unknown[], limit?: number, offset?: number): unknown[] => {
  if (!limit && !offset) return items;
  const pageParams = { limit: limit ?? 20, offset: offset ?? 0 };
  const safeOffset = Math.min(pageParams.offset, items.length);
  return items.slice(safeOffset, safeOffset + pageParams.limit);
};

// ── Shared Pagination Helper ─────────────────────────────────────────────────

/**
 * Normalize and validate pagination parameters.
 * Ensures limit is within bounds and offset is non-negative.
 */
export function normalizePaginationParams(
  limit?: number,
  offset?: number,
  maxLimit = 100
): OffsetParams {
  return {
    limit: Math.min(maxLimit, Math.max(1, limit ?? 20)),
    offset: Math.max(0, offset ?? 0),
  };
}

// ── DataLoader Factories ──────────────────────────────────────────────────────

/**
 * Create a DataLoader for batching and caching group lookups by ID.
 * Prevents N+1 query problem when resolving nested group references.
 */
export function createGroupLoader(): DataLoader<string, Group | null> {
  return new DataLoader<string, Group | null>(
    async (ids: readonly string[]) => {
      // Batch fetch groups by IDs
      const idSet = new Set(ids);
      const groups = mockGroups.filter((g) => idSet.has(g.id));

      // Return in same order as requested IDs
      return ids.map((id) => groups.find((g) => g.id === id) ?? null);
    },
    {
      // Cache results within a single request
      cache: true,
      // Batch multiple loads within 10ms window
      batchScheduleFn: (callback) => setTimeout(callback, 10),
    }
  );
}

/**
 * Create a DataLoader for batching and caching member lookups by ID.
 * Prevents N+1 query problem when resolving nested member references.
 */
export function createMemberLoader(): DataLoader<string, Member | null> {
  return new DataLoader<string, Member | null>(
    async (ids: readonly string[]) => {
      const idSet = new Set(ids);
      const members = mockMembers.filter((m) => idSet.has(m.id));
      return ids.map((id) => members.find((m) => m.id === id) ?? null);
    },
    { cache: true, batchScheduleFn: (callback) => setTimeout(callback, 10) }
  );
}

/**
 * Create a DataLoader for batching and caching member lookups by address.
 * Useful for transaction -> member resolution.
 */
export function createMemberByAddressLoader(): DataLoader<string, Member | null> {
  return new DataLoader<string, Member | null>(
    async (addresses: readonly string[]) => {
      const addressSet = new Set(addresses);
      const members = mockMembers.filter((m) => addressSet.has(m.address));
      return addresses.map((addr) => members.find((m) => m.address === addr) ?? null);
    },
    { cache: true, batchScheduleFn: (callback) => setTimeout(callback, 10) }
  );
}

/**
 * Create a DataLoader for batching groups by member lookup.
 * Returns all groups for a given member ID.
 */
export function createGroupsByMemberLoader(): DataLoader<string, Group[]> {
  return new DataLoader<string, Group[]>(
    async (memberIds: readonly string[]) => {
      return memberIds.map((memberId) => {
        const member = mockMembers.find((m) => m.id === memberId);
        if (!member) return [];
        return mockGroups.filter((g) => member.groupIds.includes(g.id));
      });
    },
    { cache: true, batchScheduleFn: (callback) => setTimeout(callback, 10) }
  );
}

/**
 * Create a DataLoader for batching transactions by group.
 * Returns all transactions for a given group ID.
 */
export function createTransactionsByGroupLoader(): DataLoader<string, Transaction[]> {
  return new DataLoader<string, Transaction[]>(
    async (groupIds: readonly string[]) => {
      return groupIds.map((groupId) => mockTransactions.filter((t) => t.groupId === groupId));
    },
    { cache: true, batchScheduleFn: (callback) => setTimeout(callback, 10) }
  );
}

/**
 * Create a DataLoader for batching transactions by member address.
 * Returns all transactions for a given member address.
 */
export function createTransactionsByMemberLoader(): DataLoader<string, Transaction[]> {
  return new DataLoader<string, Transaction[]>(
    async (addresses: readonly string[]) => {
      return addresses.map((address) =>
        mockTransactions.filter((t) => t.memberAddress === address)
      );
    },
    { cache: true, batchScheduleFn: (callback) => setTimeout(callback, 10) }
  );
}

// ── Context Factory ───────────────────────────────────────────────────────────

/**
 * GraphQL context with DataLoaders for efficient data fetching.
 * Create a new context per request to ensure fresh caching per request lifecycle.
 */
export interface GraphQLContext {
  loaders: {
    groupLoader: DataLoader<string, Group | null>;
    memberLoader: DataLoader<string, Member | null>;
    memberByAddressLoader: DataLoader<string, Member | null>;
    groupsByMemberLoader: DataLoader<string, Group[]>;
    transactionsByGroupLoader: DataLoader<string, Transaction[]>;
    transactionsByMemberLoader: DataLoader<string, Transaction[]>;
  };
}

/**
 * Factory function to create a fresh GraphQL context with DataLoaders.
 * Call this for each GraphQL request.
 */
export function createGraphQLContext(): GraphQLContext {
  return {
    loaders: {
      groupLoader: createGroupLoader(),
      memberLoader: createMemberLoader(),
      memberByAddressLoader: createMemberByAddressLoader(),
      groupsByMemberLoader: createGroupsByMemberLoader(),
      transactionsByGroupLoader: createTransactionsByGroupLoader(),
      transactionsByMemberLoader: createTransactionsByMemberLoader(),
    },
  };
}
