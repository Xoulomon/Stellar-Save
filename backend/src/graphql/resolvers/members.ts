import { paginateArray } from '../../lib/pagination';
import { mockGroups, mockMembers, mockTransactions } from '../../fixtures/mock_data';
import { normalizePaginationParams, GraphQLContext } from './shared';

import type { OffsetParams } from '../../lib/pagination';
import type { Member } from '../../models';

export const memberResolvers = {
  Query: {
    members: (_: unknown, { limit, offset }: { limit?: number; offset?: number }) => {
      const params = normalizePaginationParams(limit, offset);
      return paginateArray(mockMembers, params).data;
    },
    member: (
      _: unknown,
      { id }: { id: string },
      context: GraphQLContext
    ) => {
      // Use DataLoader for consistent caching
      return context.loaders.memberLoader.load(id);
    },
  },

  Member: {
    groups: (member: Member, _args: unknown, context: GraphQLContext) => {
      // Use DataLoader to batch group lookups
      return context.loaders.groupsByMemberLoader.load(member.id);
    },
    transactions: (member: Member, _args: unknown, context: GraphQLContext) => {
      // Use DataLoader to batch transaction lookups
      return context.loaders.transactionsByMemberLoader.load(member.address);
    },
  },
};
