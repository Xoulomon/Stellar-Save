import type { Prisma, PrismaClient } from '@prisma/client';

/**
 * Any Prisma client-like handle that can be used for data access. This is
 * either the root `PrismaClient` or the transactional client handed to a
 * `prisma.$transaction` callback, so repositories can be reused inside
 * transactions without changing their API.
 */
export type PrismaClientLike = PrismaClient | Prisma.TransactionClient;

/**
 * Repository layer over Prisma.
 *
 * Repositories wrap a `PrismaClient` instance and expose narrow, typed data
 * access methods so callers do not depend on Prisma directly. This keeps
 * boundaries clear and makes the data layer easy to mock in unit tests.
 */
export interface Repository {
  readonly client: PrismaClientLike;
}

/**
 * Base repository providing shared access to the underlying Prisma client.
 * Concrete repositories extend this class and add domain-specific methods.
 */
export abstract class BaseRepository implements Repository {
  constructor(readonly client: PrismaClientLike) {}

  /**
   * Executes `fn` inside a transaction, reusing the active transaction when
   * this repository is already bound to a `Prisma.TransactionClient`.
   */
  protected runInTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withTransaction(this.client, fn);
  }
}

/**
 * Minimal user repository. Backwards compatible: existing callers that use
 * `prisma.user` directly keep working, while new code can depend on this
 * repository instead.
 */
export class UserRepository extends BaseRepository {
  findById(id: string) {
    return this.client.user.findUnique({ where: { id } });
  }

  findByEmail(email: string) {
    return this.client.user.findUnique({ where: { email } });
  }

  create(data: { email: string; name?: string | null }) {
    return this.client.user.create({ data });
  }

  /**
   * Multi-write flow: creates a user and immediately updates it (e.g. to
   * normalize/derive fields). Runs inside a single transaction so a failure
   * in either write rolls back the whole operation.
   */
  createWithProfile(data: { email: string; name?: string | null }) {
    return this.runInTransaction(async (tx) => {
      const created = await tx.user.create({ data });
      return tx.user.update({
        where: { id: created.id },
        data: { name: data.name ?? created.name ?? null },
      });
    });
  }
}

/**
 * Factory that builds the repository bundle from a single Prisma client.
 * Callers can keep constructing their own `PrismaClient` and pass it in,
 * preserving existing behavior.
 */
export interface Repositories {
  user: UserRepository;
}

export function createRepositories(client: PrismaClientLike): Repositories {
  return {
    user: new UserRepository(client),
  };
}

/**
 * Runs `fn` inside a Prisma transaction when given a root `PrismaClient`.
 * When already inside a transaction (a `Prisma.TransactionClient` is passed),
 * the callback is invoked directly so nested calls reuse the active
 * transaction instead of opening a new one.
 */
export function withTransaction<T>(
  client: PrismaClientLike,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (isRootClient(client)) {
    return client.$transaction((tx) => fn(tx));
  }
  return fn(client);
}

/**
 * Builds a repository bundle bound to a transaction client. Useful for
 * multi-write flows that need several repositories to share one transaction.
 */
export function createTransactionalRepositories(
  client: PrismaClientLike,
  fn: (repos: Repositories) => Promise<void>,
): Promise<void> {
  return withTransaction(client, async (tx) => {
    await fn(createRepositories(tx));
  });
}

function isRootClient(client: PrismaClientLike): client is PrismaClient {
  return typeof (client as PrismaClient).$transaction === 'function';
}
