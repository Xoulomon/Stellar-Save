import * as fs from 'fs';
import * as path from 'path';

import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  CONTRACT_EVENT_TOPICS,
  CURRENT_SCHEMA_VERSION,
  type ContractEvent,
  type ContractEventTopic,
  type ContributionMadeEvent,
  type GroupCreatedEvent,
  type PayoutExecutedEvent,
} from './generated/events';

interface SchemaEvent {
  topic: string;
  fields: Record<string, string>;
}

interface EventsSchemaFile {
  version: string;
  events: Record<string, SchemaEvent>;
}

describe('@stellar-save/events-schema', () => {
  const schemaPath = path.join(__dirname, 'schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as EventsSchemaFile;

  it('keeps CURRENT_SCHEMA_VERSION aligned with schema.json', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(Number(schema.version));
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(1);
  });

  it('keeps CONTRACT_EVENT_TOPICS in sync with schema.json without duplicates', () => {
    const schemaTopics = Object.values(schema.events).map((event) => event.topic);
    expect(CONTRACT_EVENT_TOPICS).toEqual(schemaTopics);
    expect(new Set(CONTRACT_EVENT_TOPICS).size).toBe(CONTRACT_EVENT_TOPICS.length);
  });

  it('defines valid topic names and schema_version fields for every schema event', () => {
    const entries = Object.entries(schema.events);
    expect(entries.length).toBeGreaterThan(0);

    for (const [key, event] of entries) {
      expect(event.topic).toBe(key);
      expect(event.topic).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(event.fields.schema_version).toBe('u32');
      expect(Object.keys(event.fields).length).toBeGreaterThan(1);
    }
  });

  it('exposes discriminated union types for generated contract events', () => {
    const created: GroupCreatedEvent = {
      type: 'group_created',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      groupId: 1n,
      creator: 'GAAZI4TCR3TY5OJHCTJC2A4QSY5MGZTPVAJFO3T55V3L7RPLM3U6VJ6Q',
      contributionAmount: 10_000_000n,
      cycleDuration: 604_800n,
      maxMembers: 5,
      createdAt: 1_735_689_600n,
    };

    const event: ContractEvent = created;
    expect(event.type).toBe('group_created');
    expectTypeOf<ContractEventTopic>().toEqualTypeOf<ContractEvent['type']>();
    expectTypeOf<ContributionMadeEvent['amount']>().toEqualTypeOf<bigint>();
    expectTypeOf<PayoutExecutedEvent['cycle']>().toEqualTypeOf<number>();
  });
});
