/**
 * Deterministic seed fixtures for integration tests (Issue #2270).
 *
 * `seedFixtures` inserts a small, fixed dataset spanning the models the
 * integration suites exercise (users, contract events, analytics events and
 * notification preferences). IDs and timestamps are constants so every run
 * asserts against the same rows. Call `resetDatabase()` first (the
 * integration setup does); `skipDuplicates` additionally makes a re-seed
 * against a non-empty database safe.
 *
 * The client is typed structurally so the seeding logic can be unit-tested
 * with a fake Prisma client — no database required.
 */

export interface SeedUser {
  id: string;
  email: string;
  name: string;
}

export const SEED_USERS: SeedUser[] = [
  { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.com', name: 'Alice Example' },
  { id: '22222222-2222-4222-8222-222222222222', email: 'bob@example.com', name: 'Bob Example' },
  { id: '33333333-3333-4333-8333-333333333333', email: 'carol@example.com', name: 'Carol Example' },
];

export const SEED_GROUP_ID = 'seed-group-1';
export const SEED_CONTRACT_ID = 'seed-contract-1';

const SEED_TIMESTAMP = new Date('2026-01-15T12:00:00.000Z');

export const SEED_CONTRACT_EVENTS = [
  {
    id: 'seed-event-group-created',
    contractId: SEED_CONTRACT_ID,
    eventType: 'group_created',
    topics: ['group_created', SEED_GROUP_ID],
    data: {
      group_id: SEED_GROUP_ID,
      creator: SEED_USERS[0].id,
      contribution_amount: 250,
      max_members: 8,
    },
    txHash: 'seed-tx-group-created',
    ledgerSeq: 1,
    timestamp: SEED_TIMESTAMP,
    blockTime: SEED_TIMESTAMP,
  },
  {
    id: 'seed-event-contribution',
    contractId: SEED_CONTRACT_ID,
    eventType: 'contribution',
    topics: ['contribution', SEED_GROUP_ID],
    data: {
      group_id: SEED_GROUP_ID,
      member: SEED_USERS[1].id,
      amount: 250,
    },
    txHash: 'seed-tx-contribution',
    ledgerSeq: 2,
    timestamp: SEED_TIMESTAMP,
    blockTime: SEED_TIMESTAMP,
  },
] as const;

export const SEED_ANALYTICS_EVENTS = [
  {
    userId: SEED_USERS[0].id,
    groupId: SEED_GROUP_ID,
    eventType: 'transaction',
    eventName: 'seed-group-created',
    eventData: { type: 'group_created', groupId: SEED_GROUP_ID },
  },
  {
    userId: SEED_USERS[1].id,
    groupId: SEED_GROUP_ID,
    eventType: 'transaction',
    eventName: 'seed-contribution',
    eventData: { type: 'contribution', amount: 250 },
  },
] as const;

export const SEED_NOTIFICATION_PREFERENCES = [
  {
    userId: SEED_USERS[0].id,
    emailNotifications: true,
    pushNotifications: false,
    unsubscribeToken: 'seed-unsubscribe-token-1',
  },
  {
    userId: SEED_USERS[1].id,
    emailNotifications: false,
    pushNotifications: true,
    unsubscribeToken: 'seed-unsubscribe-token-2',
  },
] as const;

interface CreateManyDelegate<T> {
  createMany: (args: { data: readonly T[]; skipDuplicates?: boolean }) => Promise<unknown>;
}

/** The slice of the Prisma client the seed fixtures rely on. */
export interface SeedableClient {
  user: CreateManyDelegate<(typeof SEED_USERS)[number]>;
  contractEvent: CreateManyDelegate<(typeof SEED_CONTRACT_EVENTS)[number]>;
  analyticsEvent: CreateManyDelegate<(typeof SEED_ANALYTICS_EVENTS)[number]>;
  notificationPreference: CreateManyDelegate<
    (typeof SEED_NOTIFICATION_PREFERENCES)[number]
  >;
}

export interface SeedResult {
  users: number;
  contractEvents: number;
  analyticsEvents: number;
  notificationPreferences: number;
}

/**
 * Inserts every fixture set and reports how many rows each `createMany`
 * was asked to write. Delegates run sequentially so a failure stops the
 * seed at the first broken model instead of leaving a partial dataset
 * half-diagnosed by later errors.
 */
export async function seedFixtures(client: SeedableClient): Promise<SeedResult> {
  await client.user.createMany({ data: SEED_USERS, skipDuplicates: true });
  await client.contractEvent.createMany({
    data: SEED_CONTRACT_EVENTS,
    skipDuplicates: true,
  });
  await client.analyticsEvent.createMany({
    data: SEED_ANALYTICS_EVENTS,
    skipDuplicates: true,
  });
  await client.notificationPreference.createMany({
    data: SEED_NOTIFICATION_PREFERENCES,
    skipDuplicates: true,
  });

  return {
    users: SEED_USERS.length,
    contractEvents: SEED_CONTRACT_EVENTS.length,
    analyticsEvents: SEED_ANALYTICS_EVENTS.length,
    notificationPreferences: SEED_NOTIFICATION_PREFERENCES.length,
  };
}
