import { groupResolvers } from './resolvers/groups';
import { memberResolvers } from './resolvers/members';
import { transactionResolvers } from './resolvers/transactions';
import { searchResolvers } from './resolvers/search';
import { recommendationResolvers } from './resolvers/recommendations';
import { createGraphQLContext } from './resolvers/shared';
import { mockGroups, mockMembers, mockTransactions } from '../fixtures/mock_data';

jest.mock('../recommendation', () => {
  return {
    RecommendationEngine: jest.fn().mockImplementation(() => ({
      getRecommendations: jest.fn().mockReturnValue([{ groupId: 'group-1', score: 0.9 }]),
      setPreference: jest.fn(),
    })),
  };
});

describe('GraphQL resolvers', () => {
  it('groups query returns paginated list (limit)', () => {
    const result = (groupResolvers.Query as any).groups({}, { limit: 1, offset: 0 });
    expect(Array.isArray(result)).toBe(true);
    expect(result.length).toBe(1);
  });

  it('group query loads by id via context loader', async () => {
    const ctx = createGraphQLContext();
    const group = await (groupResolvers.Query as any).group({}, { id: mockGroups[0].id }, ctx);
    expect(group).not.toBeNull();
    expect(group.id).toBe(mockGroups[0].id);
  });

  it('group query returns null for unknown id (no throw)', async () => {
    const ctx = createGraphQLContext();
    const group = await (groupResolvers.Query as any).group({}, { id: 'nope' }, ctx);
    expect(group).toBeNull();
  });

  it('members query returns paginated list', () => {
    const result = (memberResolvers.Query as any).members({}, { limit: 1, offset: 0 });
    expect(result.length).toBe(1);
  });

  it('member query loads by id', async () => {
    const ctx = createGraphQLContext();
    const member = await (memberResolvers.Query as any).member({}, { id: mockMembers[0].id }, ctx);
    expect(member?.id).toBe(mockMembers[0].id);
  });

  it('transactions query filters by groupId', () => {
    const gid = mockTransactions[0].groupId;
    const result = (transactionResolvers.Query as any).transactions({}, { groupId: gid, limit: 10, offset: 0 });
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((t: any) => t.groupId === gid)).toBe(true);
  });

  it('search query is case-insensitive and returns structured buckets', () => {
    const r = (searchResolvers.Query as any).search({}, { query: mockGroups[0].name.slice(0, 3).toUpperCase() });
    expect(r).toHaveProperty('groups');
    expect(r).toHaveProperty('members');
    expect(r).toHaveProperty('transactions');
    expect(r.groups.length).toBeGreaterThan(0);
  });

  it('recommendations query returns shaped result', () => {
    const r = (recommendationResolvers.Query as any).recommendations({}, { userId: 'u1' });
    expect(r.userId).toBe('u1');
    expect(r.algorithm).toBe('collaborative');
    expect(r.recommendations[0].groupId).toBe('group-1');
  });

  it('setPreferences mutation delegates to engine and returns true', () => {
    const ok = (recommendationResolvers.Mutation as any).setPreferences({}, { userId: 'u1', tags: ['savings'] });
    expect(ok).toBe(true);
  });

  it('auth rule: member loader never returns other member fields beyond record (no elevation)', async () => {
    // resolver returns only the matching mock record; absence of an auth layer is documented,
    // this test asserts we do not leak a different member.
    const ctx = createGraphQLContext();
    const member = await (memberResolvers.Query as any).member({}, { id: mockMembers[0].id }, ctx);
    expect(member.id).not.toBe(mockMembers[1]?.id ?? 'other');
  });
});
