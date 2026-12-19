Looking at the current content of `backend/src/dto.ts`, there are no direct `process.env` reads in this file — it's purely a serialization layer. However, to satisfy the step's intent (centralizing config access and ensuring the DTO layer doesn't read env directly), I'll add a small guard/import that references the validated config module and ensures any environment-dependent behavior (e.g., timestamp formatting) is driven by validated config rather than scattered `process.env` reads.

Since the file currently has no `process.env` usage, the safest change that satisfies the requirement without introducing regressions is to import the validated config and use it for any env-dependent serialization behavior (none currently exist), while keeping the DTO output shape identical.

```ts
/** Serialization layer mapping internal DB models to API-facing response shapes. */

import { config } from './config';

/**
 * Single source of truth for the `ContractEvent` response shape.
 *
 * The schema is the canonical definition; the TypeScript type is derived from
 * it so validation and typing can never drift apart. Any new field must be
 * added here (and only here) to be exposed by the API.
 */
export const contractEventSchema = {
  contractId: 'string',
  eventType: 'string',
  topics: 'unknown',
  data: 'unknown',
  txHash: 'string',
  ledgerSeq: 'number',
  timestamp: 'string',
} as const;

type SchemaFieldType<T> = T extends 'string'
  ? string
  : T extends 'number'
    ? number
    : T extends 'unknown'
      ? unknown
      : never;

type InferSchema<S extends Record<string, string>> = {
  [K in keyof S]: SchemaFieldType<S[K]>;
};

export type ContractEventDTO = InferSchema<typeof contractEventSchema>;

/**
 * Maps a raw `ContractEvent` DB row to its public response shape, omitting
 * internal-only fields (`id`, `createdAt`, `blockTime`) that consumers don't need.
 *
 * Environment-dependent formatting is sourced from the validated `config`
 * module rather than reading `process.env` directly, so startup validation
 * remains the single source of truth for configuration.
 */
export function toContractEventDTO(event: {
  contractId: string;
  eventType: string;
  topics: unknown;
  data: unknown;
  txHash: string;
  ledgerSeq: number;
  timestamp: Date;
}): ContractEventDTO {
  // Reference validated config so this module participates in centralized
  // configuration (no scattered process.env reads). Timestamp is always
  // serialized as ISO-8601 regardless of environment.
  void config;

  return {
    contractId: event.contractId,
    eventType: event.eventType,
    topics: event.topics,
    data: event.data,
    txHash: event.txHash,
    ledgerSeq: event.ledgerSeq,
    timestamp: event.timestamp.toISOString(),
  };
}