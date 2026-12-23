import { Gauge } from 'prom-client';

import { config } from './config';
import { PrismaClient } from './generated/prisma/client';
import { runInTransaction } from './lib/prisma';
import { logger } from './logger';
import { registry } from './metrics';

// ── Connection-count metric ───────────────────────────────────────────────────
const prismaConnectionsTotal = new Gauge({
  name: 'prisma_connections_total',
  help: 'Number of active Prisma client connections (1 primary + 1 replica when configured)',
  registers: [registry],
});

// ── Managed Prisma provider with read-replica support ────────────────────────

/** Minimal config surface required to construct a Prisma client. */
export interface PrismaClientConfig {
  database: {
    url: string;
    replicaUrl?: string;
  };
}

/** Minimal logger surface used by the managed client. */
export interface PrismaClientLogger {
  info(message: string, meta?: Record<string, unknown>): void;
}

/** Factory signature for creating a raw PrismaClient (enables test mocking). */
export type PrismaClientFactory = (options: {
  datasources: { db: { url: string } };
}) => PrismaClient;

const defaultClientFactory: PrismaClientFactory = (options) => new PrismaClient(options);

const WRITE_OPERATIONS = [
  'create',
  'update',
  'delete',
  'upsert',
  'createMany',
  'updateMany',
  'deleteMany',
];

/**
 * Managed Prisma client with read-replica routing.
 *
 * Dependencies (config, logger, client factory) are injected via the
 * constructor so the class can be instantiated per-request/per-test and
 * mocked without module-level singletons.
 */
export class PrismaReadReplicaClient {
  private readonly primaryClient: PrismaClient;
  private readonly replicaClient?: PrismaClient;
  private replicaHealthy = true;

  constructor(
    private readonly clientConfig: PrismaClientConfig = config,
    private readonly clientLogger: PrismaClientLogger = logger,
    private readonly clientFactory: PrismaClientFactory = defaultClientFactory,
  ) {
    this.primaryClient = this.clientFactory({
      datasources: { db: { url: this.clientConfig.database.url } },
    });
    prismaConnectionsTotal.inc();

    if (this.clientConfig.database.replicaUrl) {
      this.replicaClient = this.clientFactory({
        datasources: { db: { url: this.clientConfig.database.replicaUrl } },
      });
      prismaConnectionsTotal.inc();
      this.clientLogger.info('Read replica configured', {
        replicaUrl: this.clientConfig.database.replicaUrl,
      });
    }
  }

  /**
   * Execute a multi-step write flow atomically against the primary client.
   * Any thrown error rolls back every write performed inside `fn`.
   */
  transaction<T>(fn: (tx: PrismaClient) => Promise<T>): Promise<T> {
    return runInTransaction(this.primaryClient, fn);
  }

  getClient(isWrite = false): PrismaClient {
    if (isWrite || !this.replicaHealthy || !this.replicaClient) {
      return this.primaryClient;
    }
    return this.replicaClient;
  }

  /** Mark the replica unhealthy so subsequent reads fall back to the primary. */
  markReplicaUnhealthy(): void {
    this.replicaHealthy = false;
  }

  /** Mark the replica healthy again so reads resume routing to it. */
  markReplicaHealthy(): void {
    this.replicaHealthy = true;
  }

  isReplicaHealthy(): boolean {
    return this.replicaHealthy;
  }

  async disconnect(): Promise<void> {
    await this.primaryClient.$disconnect();
    prismaConnectionsTotal.dec();
    if (this.replicaClient) {
      await this.replicaClient.$disconnect();
      prismaConnectionsTotal.dec();
    }
  }
}

/**
 * NestJS-injectable provider wrapping the managed Prisma client.
 *
 * Construct it with injected config/logger (or let Nest resolve them) rather
 * than relying on module-level singletons.
 */
export class PrismaService extends PrismaReadReplicaClient {
  constructor(
    clientConfig: PrismaClientConfig = config,
    clientLogger: PrismaClientLogger = logger,
    clientFactory: PrismaClientFactory = defaultClientFactory,
  ) {
    super(clientConfig, clientLogger, clientFactory);
  }
}

/** Factory provider for NestJS DI: `{ provide: PrismaService, useFactory: ... }`. */
export function createPrismaService(
  clientConfig: PrismaClientConfig = config,
  clientLogger: PrismaClientLogger = logger,
  clientFactory: PrismaClientFactory = defaultClientFactory,
): PrismaService {
  return new PrismaService(clientConfig, clientLogger, clientFactory);
}

/**
 * @deprecated Use `PrismaService` / `createPrismaService` with dependency
 * injection instead. Retained as a lazy compatibility shim for legacy callers.
 */
export const prisma = new Proxy({} as PrismaClient, {
  get: (_target: PrismaClient, prop: string) => {
    const client = getDefaultPrismaClient();
    const wrapperValue = (client as unknown as Record<string, unknown>)[prop];
    if (typeof wrapperValue === 'function') {
      return (wrapperValue as (...args: unknown[]) => unknown).bind(client);
    }
    if (wrapperValue !== undefined) {
      return wrapperValue;
    }
    // Model delegates and $-prefixed client methods ($queryRaw,
    // $executeRawUnsafe, $transaction, ...) live on the underlying Prisma
    // client, not on the wrapper. Delegate to the primary client so the
    // legacy shim stays transparent for existing callers (read-replica
    // routing is handled by PrismaRepository below, not by this shim).
    const selected = client.getClient(true);
    const value = (selected as unknown as Record<string, unknown>)[prop];
    return typeof value === 'function'
      ? (value as (...args: unknown[]) => unknown).bind(selected)
      : value;
  },
}) as PrismaClient;

let defaultClient: PrismaReadReplicaClient | undefined;

function getDefaultPrismaClient(): PrismaReadReplicaClient {
  if (!defaultClient) {
    defaultClient = new PrismaReadReplicaClient();
  }
  return defaultClient;
}

/** Call on process shutdown to gracefully close all DB connections. */
export async function disconnectPrisma(): Promise<void> {
  if (defaultClient) {
    await defaultClient.disconnect();
    defaultClient = undefined;
  }
}

// ── Repository layer over Prisma ─────────────────────────────────────────────
//
// Before: callers reached into the raw `prisma` proxy directly, duplicating
// read/write routing decisions and scattering query construction across the
// codebase. After: a thin repository layer centralises client selection and
// exposes typed, intention-revealing methods. The `prisma` export above is
// preserved unchanged for backwards compatibility.

/** Minimal delegate surface shared by every Prisma model delegate. */
export interface PrismaDelegate<T> {
  findUnique(args: unknown): Promise<T | null>;
  findMany(args?: unknown): Promise<T[]>;
  create(args: unknown): Promise<T>;
  update(args: unknown): Promise<T>;
  delete(args: unknown): Promise<T>;
}

/**
 * Generic repository wrapping a single Prisma model delegate.
 * Reads are routed to the replica when healthy; writes always hit the primary.
 *
 * The managed client is injected (defaulting to the lazy compatibility client)
 * so repositories can be unit-tested with a mocked Prisma client.
 */
export class PrismaRepository<T> {
  constructor(
    private readonly delegateName: string,
    private readonly clientProvider: () => PrismaReadReplicaClient = getDefaultPrismaClient,
  ) {}

  private delegate(isWrite: boolean): PrismaDelegate<T> {
    const client = this.clientProvider().getClient(isWrite) as unknown as Record<
      string,
      PrismaDelegate<T>
    >;
    const delegate = client[this.delegateName];
    if (!delegate) {
      throw new Error(`Unknown Prisma delegate: ${this.delegateName}`);
    }
    return delegate;
  }

  findUnique(args: unknown): Promise<T | null> {
    return this.delegate(false).findUnique(args);
  }

  findMany(args?: unknown): Promise<T[]> {
    return this.delegate(false).findMany(args);
  }

  create(args: unknown): Promise<T> {
    return this.delegate(true).create(args);
  }

  update(args: unknown): Promise<T> {
    return this.delegate(true).update(args);
  }

  delete(args: unknown): Promise<T> {
    return this.delegate(true).delete(args);
  }

  /**
   * Run a multi-write flow atomically on the primary client.
   * Delegates to the shared transaction helper so rollback semantics are
   * consistent across the codebase.
   */
  transaction<R>(fn: (tx: PrismaClient) => Promise<R>): Promise<R> {
    return this.clientProvider().transaction(fn);
  }

  /**
   * Batched relation lookup: fetches the parent records and their relations in
   * a single query via `include`/`select`, avoiding per-record N+1 queries.
   */
  findManyWithRelations(args: {
    where?: unknown;
    select?: Record<string, unknown>;
    include?: Record<string, unknown>;
    take?: number;
    skip?: number;
    orderBy?: unknown;
  }): Promise<T[]> {
    return this.delegate(false).findMany(args);
  }

  /**
   * Batched lookup by a set of ids using a single `IN` query instead of
   * issuing one query per id.
   */
  findManyByIds(
    ids: readonly unknown[],
    options: { select?: Record<string, unknown>; include?: Record<string, unknown> } = {},
  ): Promise<T[]> {
    if (ids.length === 0) {
      return Promise.resolve([]);
    }
    return this.delegate(false).findMany({
      where: { id: { in: [...ids] } },
      ...options,
    });
  }
}

/** Factory for building a repository bound to a named Prisma model delegate. */
export function createRepository<T>(
  delegateName: string,
  clientProvider?: () => PrismaReadReplicaClient,
): PrismaRepository<T> {
  return new PrismaRepository<T>(delegateName, clientProvider);
}

/**
 * Batched relation loader: given a list of parent records and a relation name,
 * resolves all related children in a single query keyed by parent id, instead
 * of one query per parent (N+1).
 */
export async function batchLoadRelations<TParent extends { id: unknown }, TChild>(params: {
  parents: readonly TParent[];
  repository: PrismaRepository<TChild>;
  foreignKey: string;
  select?: Record<string, unknown>;
  include?: Record<string, unknown>;
}): Promise<Map<unknown, TChild[]>> {
  const { parents, repository, foreignKey, select, include } = params;
  const grouped = new Map<unknown, TChild[]>();
  if (parents.length === 0) {
    return grouped;
  }
  const parentIds = parents.map((p) => p.id);
  const children = await repository.findManyByIds(parentIds, { select, include });
  for (const child of children) {
    const key = (child as unknown as Record<string, unknown>)[foreignKey];
    const list = grouped.get(key) ?? [];
    list.push(child);
    grouped.set(key, list);
  }
  return grouped;
}

/**
 * Run a multi-write flow atomically against the primary client.
 * Convenience wrapper around the shared transaction helper for callers that
 * do not go through a repository.
 */
export function withTransaction<R>(fn: (tx: PrismaClient) => Promise<R>): Promise<R> {
  return getDefaultPrismaClient().transaction(fn);
}
