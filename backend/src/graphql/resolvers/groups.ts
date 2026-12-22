import { paginateArray } from '../../lib/pagination';
import { mockGroups, mockMembers, mockTransactions } from '../../fixtures/mock_data';
import { normalizePaginationParams, GraphQLContext } from './shared';

import type { OffsetParams } from '../../lib/pagination';
import type { Group } from '../../models';

export const groupResolvers = {
  Query: {
    groups: (_: unknown, { limit, offset }: { limit?: number; offset?: number }) => {
      const params = normalizePaginationParams(limit, offset);
      return paginateArray(mockGroups, params).data;
    },
    group: (
      _: unknown,
      { id }: { id: string },
      context: GraphQLContext
    ) => {
      // Use DataLoader for consistent caching
      return context.loaders.groupLoader.load(id);
    },
  },

  Group: {
    members: (group: Group, _args: unknown, context: GraphQLContext) => {
      // Use DataLoader to batch member lookups
      return Promise.all(
        mockMembers
          .filter((m) => m.groupIds.includes(group.id))
          .map((m) => context.loaders.memberLoader.load(m.id))
      );
    },
    transactions: (group: Group, _args: unknown, context: GraphQLContext) => {
      // Use DataLoader to batch transaction lookups
      return context.loaders.transactionsByGroupLoader.load(group.id);
    },
  },
};
