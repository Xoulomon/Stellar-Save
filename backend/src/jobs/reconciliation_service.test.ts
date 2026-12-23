jest.mock('../utils/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../metrics', () => ({ metrics: { recordJobSuccess: jest.fn(), recordJobFailure: jest.fn() } }));

jest.mock('../lib/retry_policies', () => ({
  jobRetryPolicy: { attempts: 1, initialDelayMs: 0, maxDelayMs: 0, jitter: 0, isRetryable: () => true },
  withRetry: async (fn: any, opts: any = {}) => {
    const attempts = opts.attempts ?? 1; let last: any;
    for (let i = 0; i < attempts; i++) { try { return await fn(); } catch (e) { last = e; opts.onRetry?.(e, i + 1); } }
    throw last;
  },
}));
jest.mock('../config', () => ({ config: { instanceId: 'test-instance' } }));

jest.mock('../lib/transaction', () => ({ runInTransaction: (fn: any) => fn({ tx: true }) }));

import { JobRunner, createReconciliationJob } from './reconciliation_service';

function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    set: jest.fn(async (key: string, value: string, _px: string, _ttl: number, mode: string) => {
      if (mode === 'NX') {
        if (store.has(key)) return null;
        store.set(key, value);
        return 'OK';
      }
      store.set(key, value);
      return 'OK';
    }),
    eval: jest.fn(async (_script: string, _n: number, key: string, value: string) => {
      if (store.get(key) === value) { store.delete(key); return 1; }
      return 0;
    }),
    lpush: jest.fn(async () => 1),
    lrange: jest.fn(async () => []),
    del: jest.fn(async () => 1),
  } as any;
}

describe('JobRunner (reconciliation_service)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('acquires lock, runs job, releases lock, records success', async () => {
    const redis = fakeRedis();
    const runner = new JobRunner({ redis, retryPolicy: { execute: async (fn: any) => fn() } as any, idempotencyWindowMs: 60_000 });
    const run = jest.fn().mockResolvedValue(undefined);
    const job = { name: 'recon', schedule: 1000, run };

    await runner.execute(job);
    expect(run).toHaveBeenCalledTimes(1);
    expect(redis.eval).toHaveBeenCalled(); // lock released
  });

  it('skips when lock is held (overlap guard)', async () => {
    const redis = fakeRedis();
    // pre-hold lock
    redis.store.set('job:lock:recon', 'other');
    const runner = new JobRunner({ redis, retryPolicy: { execute: async (fn: any) => fn() } as any });
    const run = jest.fn();
    await runner.execute({ name: 'recon', schedule: 1000, run });
    expect(run).not.toHaveBeenCalled();
  });

  it('is idempotent within window (second execute is a no-op)', async () => {
    const redis = fakeRedis();
    const runner = new JobRunner({ redis, retryPolicy: { execute: async (fn: any) => fn() } as any, idempotencyWindowMs: 60_000 });
    const run = jest.fn().mockResolvedValue(undefined);
    const job = { name: 'recon', schedule: 1000, run };

    await runner.execute(job);
    await runner.execute(job);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('retries then dead-letters on persistent failure', async () => {
    const redis = fakeRedis();
    const policy = {
      execute: async (fn: any) => {
        let last: any;
        for (let i = 0; i < 2; i++) { try { return await fn(); } catch (e) { last = e; } }
        throw last;
      },
    };
    const runner = new JobRunner({ redis, retryPolicy: policy as any, idempotencyWindowMs: 60_000 });
    const run = jest.fn().mockRejectedValue(new Error('db down'));
    const job = { name: 'recon', schedule: 1000, run };

    await runner.execute(job);
    expect(run).toHaveBeenCalledTimes(2);
    expect(redis.lpush).toHaveBeenCalled(); // dead-lettered
  });
});

describe('createReconciliationJob', () => {
  it('wraps reconcile fn as a named job', async () => {
    const reconcile = jest.fn().mockResolvedValue(undefined);
    const job = createReconciliationJob(reconcile, 5000);
    expect(job.name).toBe('reconciliation');
    expect(job.schedule).toBe(5000);
    await job.run();
    // createReconciliationJob passes reconcile through runInTransaction
    expect(reconcile).toHaveBeenCalled();
  });
});
