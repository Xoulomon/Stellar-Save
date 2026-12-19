/**
 * Canonical Prisma client singleton.
 *
 * Re-exports the single managed Prisma instance (`prisma`) with read-replica
 * support and the graceful-shutdown helper (`disconnectPrisma`) from
 * `prisma_client.ts`. Import the singleton from this module instead of calling
 * `new PrismaClient()` so the whole service shares one connection pool (#88).
 *
 * Also exposes batching helpers used by group/member lookups to avoid N+1
 * queries (#2070). These helpers always operate on the canonical singleton so
 * that batched reads share the same connection pool and read-replica routing.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma_client';

export { prisma, disconnectPrisma } from '../prisma_client';

/**
 * The transactional Prisma client handed to callbacks executed inside
 * {@link runInTransaction}. Repository/service helpers should accept this type
 * (or a union with the full client) so they can participate in a transaction
 * instead of reaching for the global singleton.
 */
export type TransactionClient = Prisma.TransactionClient;

/**
 * Options accepted by {@link runInTransaction}. Mirrors the subset of
 * `prisma.$transaction` options the service relies on, with sensible defaults
 * for interactive transactions.
 */
export interface TransactionOptions {
  /** Maximum time (ms) the transaction may run before being rolled back. */
  timeout?: number;
  /** Maximum time (ms) to wait for a connection/transaction slot. */
  maxWait?: number;
  /** Transaction isolation level. */
  isolationLevel?: Prisma.TransactionIsolationLevel;
}

/** Default interactive transaction timeout (ms). */
export const DEFAULT_TRANSACTION_TIMEOUT = 10_000;
/** Default time (ms) to wait for a transaction slot. */
export const DEFAULT_TRANSACTION_MAX_WAIT = 5_000;

/**
 * Runs `fn` inside a single interactive Prisma transaction.
 *
 * All writes performed through the provided `tx` client are committed
 * atomically; if `fn` throws (or the transaction times out) every write is
 * rolled back and the error is re-thrown to the caller.
 *
 * @param fn - Callback receiving the transactional client.
 * @param options - Optional timeout / maxWait / isolation overrides.
 * @returns The value resolved by `fn`.
 */
export async function runInTransaction<T>(
  fn: (tx: TransactionClient) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const { timeout = DEFAULT_TRANSACTION_TIMEOUT, maxWait = DEFAULT_TRANSACTION_MAX_WAIT, isolationLevel } = options;

  return prisma.$transaction(
    (tx) => fn(tx),
    {
      timeout,
      maxWait,
      ...(isolationLevel ? { isolationLevel } : {}),
    },
  );
}

/**
 * Minimal structural type for the Prisma client used by the batching helpers.
 * Kept intentionally loose so tests can inject lightweight mocks.
 */
export type PrismaLike = {
  [key: string]: unknown;
};

/**
 * Injection token for the Prisma client. Use with Nest's `@Inject(PRISMA_TOKEN)`
 * (or the equivalent container) to constructor-inject the client instead of
 * reaching for a module-level singleton (#2222).
 */
export const PRISMA_TOKEN = 'PRISMA_CLIENT';

/**
 * Factory that resolves the Prisma client for dependency injection. Defaults
 * to the canonical singleton so production wiring is unchanged, while tests can
 * pass a mock client to avoid touching the real connection pool.
 */
export function createPrismaClient(client: PrismaLike = prisma): PrismaLike {
  return client;
}

/**
 * Nest-style provider descriptor for the Prisma client. Consumers can register
 * this in a module and inject the client via {@link PRISMA_TOKEN}.
 */
export const prismaProvider = {
  provide: PRISMA_TOKEN,
  useFactory: () => createPrismaClient(),
};

/**
 * Maximum number of ids accepted by a single batched lookup. Keeps generated
 * `IN (...)` clauses within safe bounds for the underlying database drivers.
 */
export const MAX_BATCH_SIZE = 1000;

/**
 * Splits an array into chunks of at most `size` elements.
 *
 * @param items - The items to chunk.
 * @param size - Maximum chunk size (defaults to {@link MAX_BATCH_SIZE}).
 * @returns An array of chunks; empty input yields an empty array.
 */
export function chunk<T>(items: readonly T[], size: number = MAX_BATCH_SIZE): T[][] {
  if (!Number.isInteger(size) || size <= 0) {
    throw new RangeError(`chunk size must be a positive integer, received: ${size}`);
  }
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Deduplicates and filters out nullish/empty ids before a batched lookup.
 *
 * @param ids - Raw ids that may contain duplicates or nullish values.
 * @returns A de-duplicated array of non-empty string ids.
 */
export function normalizeIds(ids: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of ids) {
    if (typeof id !== 'string' || id.length === 0) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

/**
 * Runs a batched `findMany`-style lookup against the canonical Prisma client,
 * chunking ids to avoid oversized `IN (...)` clauses and N+1 query patterns.
 *
 * The `findMany` callback receives each chunk of ids and must return the rows
 * for that chunk. Results from all chunks are concatenated in order.
 *
 * @param ids - Raw ids to look up (duplicates/nullish values are removed).
 * @param findMany - Callback performing the lookup for a single chunk.
 * @param size - Maximum chunk size (defaults to {@link MAX_BATCH_SIZE}).
 * @returns The concatenated rows for all chunks.
 */
export async function batchFindMany<T, R>(
  ids: readonly (string | null | undefined)[],
  findMany: (chunkIds: string[]) => Promise<R[]>,
  size: number = MAX_BATCH_SIZE,
): Promise<R[]> {
  const normalized = normalizeIds(ids);
  if (normalized.length === 0) return [];

  const results: R[] = [];
  for (const chunkIds of chunk(normalized, size)) {
    const rows = await findMany(chunkIds);
    results.push(...rows);
  }
  return results;
}

/**
 * Runs a batched lookup against an injected Prisma client, avoiding N+1 query
 * patterns (#2225). The `delegate` is the name of the model delegate on the
 * client (e.g. `'group'`); the lookup calls `delegate.findMany` once per chunk
 * with `{ where: { [idField]: { in: chunkIds } } }` merged with `args`.
 *
 * @param client - Prisma client (or mock) to query.
 * @param delegate - Model delegate name on the client.
 * @param idField - Field to match the ids against.
 * @param ids - Raw ids to look up (duplicates/nullish values are removed).
 * @param args - Optional extra `findMany` arguments (e.g. `include`/`select`).
 * @param size - Maximum chunk size (defaults to {@link MAX_BATCH_SIZE}).
 * @returns The concatenated rows for all chunks.
 */
export async function batchFindManyWithClient<T = unknown>(
  client: PrismaLike,
  delegate: string,
  idField: string,
  ids: readonly (string | null | undefined)[],
  args: Record<string, unknown> = {},
  size: number = MAX_BATCH_SIZE,
): Promise<T[]> {
  const model = client[delegate] as
    | { findMany?: (query: Record<string, unknown>) => Promise<T[]> }
    | undefined;
  if (!model || typeof model.findMany !== 'function') {
    throw new TypeError(`Prisma delegate "${delegate}" does not expose findMany`);
  }

  const findMany = model.findMany.bind(model);
  return batchFindMany<T, T>(
    ids,
    (chunkIds) =>
      findMany({
        ...args,
        where: {
          ...(args.where as Record<string, unknown> | undefined),
          [idField]: { in: chunkIds },
        },
      }),
    size,
  );
}

/**
 * Returns the Prisma client. When `client` is provided it is returned as-is,
 * enabling dependency injection and mocking in tests (#2222); otherwise the
 * canonical singleton is returned so existing callers keep working.
 */
export function getPrismaClient(client?: PrismaLike): PrismaLike {
  return client ?? prisma;
}