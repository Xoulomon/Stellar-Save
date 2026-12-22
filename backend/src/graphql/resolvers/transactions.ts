import { paginateArray } from '../../lib/pagination';
import { mockGroups, mockMembers, mockTransactions } from '../../fixtures/mock_data';
import { normalizePaginationParams, GraphQLContext } from './shared';

import type { OffsetParams } from '../../lib/pagination';
import type { Transaction } from '../../models';

export const transactionResolvers = {
  Query: {
    transactions: (
      _: unknown,
      { groupId, limit, offset }: { groupId?: string; limit?: number; offset?: number }
    ) => {
      const filtered = groupId
        ? mockTransactions.filter((t) => t.groupId === groupId)
        : mockTransactions;

      const params = normalizePaginationParams(limit, offset);
      return paginateArray(filtered, params).data;
    },
    transaction: (_: unknown, { id }: { id: string }) =>
      mockTransactions.find((t) => t.id === id) ?? null,
  },

  Transaction: {
    group: (tx: Transaction, _args: unknown, context: GraphQLContext) => {
      // Use DataLoader to batch group lookups
      return context.loaders.groupLoader.load(tx.groupId);
    },
    member: (tx: Transaction, _args: unknown, context: GraphQLContext) => {
      // Use DataLoader to batch member lookups by address
      return context.loaders.memberByAddressLoader.load(tx.memberAddress);
    },
  },
};