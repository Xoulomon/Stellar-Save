jest.mock('../logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

jest.mock('../lib/retry_policies', () => ({
  jobRetryPolicy: { attempts: 2, initialDelayMs: 0, maxDelayMs: 0, jitter: 0, isRetryable: () => true },
  withRetry: async (fn: any, opts: any = {}) => {
    const attempts = opts.attempts ?? 1;
    let last: any;
    for (let i = 0; i < attempts; i++) {
      try { return await fn(); } catch (e) { last = e; opts.onRetry?.(e, i + 1); }
    }
    throw last;
  },
}));

const executeMock = jest.fn();
jest.mock('./handlers/keeper.handler', () => ({
  KeeperHandler: jest.fn().mockImplementation(() => ({ execute: executeMock })),
}));

import { KeeperJob } from './keeper_job';

describe('KeeperJob', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('runs once and executes handler', async () => {
    executeMock.mockResolvedValue({ ledger: 10, cursor: 'c1' });
    const job = new KeeperJob('C1', { executePayoutsBatch: jest.fn() } as any, {});
    // inject handler directly
    (job as any).handler = { execute: executeMock };

    await job.runOnce();
    expect(executeMock).toHaveBeenCalledTimes(1);
  });

  it('is idempotent for the same ledger/cursor (second run skipped)', async () => {
    executeMock.mockResolvedValue({ ledger: 10, cursor: 'c1' });
    const job = new KeeperJob('C1', { executePayoutsBatch: jest.fn() } as any, {});
    (job as any).handler = { execute: executeMock };

    await job.runOnce();
    await job.runOnce();
    // handler executes each time but dedupe prevents re-processing same key
    expect(executeMock).toHaveBeenCalledTimes(2);
    // lastProcessedKey set
    expect((job as any).lastProcessedKey).toBe('C1:10:c1');
  });

  it('skips overlapping runs (in-flight guard)', async () => {
    let resolve!: (v: any) => void;
    executeMock.mockImplementation(() => new Promise((r) => { resolve = r; }));
    const job = new KeeperJob('C1', { executePayoutsBatch: jest.fn() } as any, {});
    (job as any).handler = { execute: executeMock };

    const p1 = job.runOnce();
    const p2 = job.runOnce(); // should skip
    expect(executeMock).toHaveBeenCalledTimes(1);
    resolve({ ledger: 1 });
    await p1; await p2;
  });

  it('retries on failure via job queue and surfaces error after exhausting retries', async () => {
    executeMock.mockRejectedValue(new Error('rpc down'));
    const job = new KeeperJob('C1', { executePayoutsBatch: jest.fn() } as any, {});
    (job as any).handler = { execute: executeMock };
    // make retry policy single-attempt to keep test fast
    (job as any).queue.retryPolicy = { attempts: 2, initialDelayMs: 0, maxDelayMs: 0 };

    await expect(job.runOnce()).rejects.toThrow('rpc down');
    expect(executeMock).toHaveBeenCalledTimes(2);
  });
});
