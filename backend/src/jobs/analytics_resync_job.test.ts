jest.mock('node-cron', () => ({
  schedule: jest.fn(),
}), { virtual: true });
import cron from 'node-cron';

jest.mock('../logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../prisma_client', () => ({ prisma: {} }));

const runInTransactionMock = jest.fn(async (fn: any) => fn({ tx: true }));
jest.mock('../lib/transaction', () => ({ runInTransaction: (fn: any) => runInTransactionMock(fn) }));

const executeMock = jest.fn().mockResolvedValue(undefined);
const retryExecuteMock = jest.fn(async (fn: any) => fn());
jest.mock('./handlers/analytics.handler', () => ({
  AnalyticsHandler: jest.fn().mockImplementation(() => ({ execute: executeMock })),
}));
jest.mock('../lib/retry_policies', () => ({
  jobRetryPolicy: { execute: (fn: any) => retryExecuteMock(fn) },
}));

import { ANALYTICS_RESYNC_JOB_NAME, startAnalyticsResyncJob } from './analytics_resync_job';

describe('analytics_resync_job', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('schedules and enqueues with an idempotency key (skips overlap)', async () => {
    let scheduled: (() => Promise<void>) | undefined;
    const start = jest.fn();
    (cron.schedule as jest.Mock).mockImplementation((_s: string, fn: any) => {
      scheduled = fn;
      return { start, stop: jest.fn() } as any;
    });

    const enqueue = jest.fn().mockResolvedValue(undefined);
    const register = jest.fn();
    const queue = { enqueue, register } as any;
    const handler = { execute: executeMock } as any;

    startAnalyticsResyncJob('*/5 * * * *', { queue, handler });

    expect(register).toHaveBeenCalledWith(ANALYTICS_RESYNC_JOB_NAME, expect.any(Function));
    expect(start).toHaveBeenCalled();

    await scheduled!();
    expect(enqueue).toHaveBeenCalledTimes(1);
    const [name, payload] = enqueue.mock.calls[0];
    expect(name).toBe(ANALYTICS_RESYNC_JOB_NAME);
    expect(payload.idempotencyKey).toContain(`${ANALYTICS_RESYNC_JOB_NAME}:`);

    // in-flight guard: second tick while first still pending is skipped
    let resolveEnqueue!: () => void;
    enqueue.mockImplementationOnce(() => new Promise<void>((r) => { resolveEnqueue = r; }));
    const p1 = scheduled!();
    const p2 = scheduled!();
    await p2;
    expect(enqueue).toHaveBeenCalledTimes(2); // only the pending one started
    resolveEnqueue();
    await p1;
  });

  it('runs handler through retry policy and transaction when registered job executes', async () => {
    let registered: ((p?: unknown) => Promise<void>) | undefined;
    (cron.schedule as jest.Mock).mockReturnValue({ start: jest.fn() } as any);
    const queue = { enqueue: jest.fn(), register: jest.fn((_: string, fn: any) => { registered = fn; }) } as any;

    startAnalyticsResyncJob(undefined, { queue, handler: { execute: executeMock } as any });
    await registered!();

    expect(retryExecuteMock).toHaveBeenCalledTimes(1);
    expect(runInTransactionMock).toHaveBeenCalledTimes(1);
    expect(executeMock).toHaveBeenCalledWith(25, { tx: true });
  });

  it('logs and recovers on enqueue failure (does not throw out of tick)', async () => {
    let scheduled: (() => Promise<void>) | undefined;
    (cron.schedule as jest.Mock).mockImplementation((_s: string, fn: any) => {
      scheduled = fn;
      return { start: jest.fn() } as any;
    });
    const queue = { enqueue: jest.fn().mockRejectedValue(new Error('boom')), register: jest.fn() } as any;
    startAnalyticsResyncJob('*/5 * * * *', { queue, handler: { execute: executeMock } as any });

    await expect(scheduled!()).resolves.toBeUndefined();
  });
});
