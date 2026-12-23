/**
 * Unit tests for the seed fixtures (Issue #2270): a recording fake client
 * proves every fixture set is written exactly once, in dependency order,
 * with the deterministic constants the integration suites assert against.
 */
import {
  SEED_ANALYTICS_EVENTS,
  SEED_CONTRACT_EVENTS,
  SEED_GROUP_ID,
  SEED_NOTIFICATION_PREFERENCES,
  SEED_USERS,
  seedFixtures,
} from './seed';

import type { SeedableClient } from './seed';

function recordingClient() {
  const calls: Array<{ delegate: string; data: unknown; skipDuplicates?: boolean }> = [];
  const make = (name: string) => ({
    createMany: jest.fn(async (args: { data: unknown; skipDuplicates?: boolean }) => {
      calls.push({ delegate: name, data: args.data, skipDuplicates: args.skipDuplicates });
      return { count: Array.isArray(args.data) ? args.data.length : 0 };
    }),
  });
  const client = {
    user: make('user'),
    contractEvent: make('contractEvent'),
    analyticsEvent: make('analyticsEvent'),
    notificationPreference: make('notificationPreference'),
  } as unknown as SeedableClient;
  return { client, calls };
}

describe('seedFixtures', () => {
  it('writes every fixture set once, in order, with skipDuplicates', async () => {
    const { client, calls } = recordingClient();

    const result = await seedFixtures(client);

    expect(calls.map((c) => c.delegate)).toEqual([
      'user',
      'contractEvent',
      'analyticsEvent',
      'notificationPreference',
    ]);
    expect(calls.every((c) => c.skipDuplicates === true)).toBe(true);
    expect(result).toEqual({
      users: SEED_USERS.length,
      contractEvents: SEED_CONTRACT_EVENTS.length,
      analyticsEvents: SEED_ANALYTICS_EVENTS.length,
      notificationPreferences: SEED_NOTIFICATION_PREFERENCES.length,
    });
  });

  it('fixtures are internally consistent (ids, group references, unique tokens)', () => {
    const userIds = new Set(SEED_USERS.map((u) => u.id));
    expect(userIds.size).toBe(SEED_USERS.length);

    for (const event of SEED_CONTRACT_EVENTS) {
      expect(event.data).toMatchObject({ group_id: SEED_GROUP_ID });
    }
    for (const event of SEED_ANALYTICS_EVENTS) {
      expect(event.groupId).toBe(SEED_GROUP_ID);
      expect(userIds.has(event.userId as string)).toBe(true);
    }
    const tokens = SEED_NOTIFICATION_PREFERENCES.map((p) => p.unsubscribeToken);
    expect(new Set(tokens).size).toBe(tokens.length);
    for (const preference of SEED_NOTIFICATION_PREFERENCES) {
      expect(userIds.has(preference.userId)).toBe(true);
    }
  });

  it('stops at the first failing delegate instead of seeding further', async () => {
    const { client, calls } = recordingClient();
    (client.contractEvent.createMany as jest.Mock).mockRejectedValueOnce(new Error('boom'));

    await expect(seedFixtures(client)).rejects.toThrow('boom');
    // The failing delegate's recording wrapper was replaced by the mock, so
    // only the preceding successful delegate is recorded — crucially, no
    // later delegate (analyticsEvent, notificationPreference) was called.
    expect(calls.map((c) => c.delegate)).toEqual(['user']);
    expect(client.analyticsEvent.createMany).not.toHaveBeenCalled();
  });
});
