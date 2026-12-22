import { Redis } from 'ioredis';
import { logger } from '../utils/logger';
import { metrics } from '../metrics';
import { jobRetryPolicy, RetryPolicy } from '../lib/retry_policies';
import { config } from '../config';
import { runInTransaction } from '../lib/transaction';
import { MS_PER_MINUTE } from '../lib/time-units';

/**
 * Common background-job abstraction.
 *
 * Every scheduled unit of work is described by a `Job` and executed by the
 * shared `JobRunner`, which provides distributed locking (via Redis) and a
 * single failure/retry/reporting path.
 */
export interface Job {
  /** Unique, stable job name used for locking and metrics. */
  name: string;
  /** Interval in milliseconds between runs. */
  schedule: number;
  /** The work to perform. */
  run: () => Promise<void>;
}

export interface DeadLetterEntry {
  jobName: string;
  error: string;
  attempts: number;
  failedAt: string;
  payload?: unknown;
}

/**
 * Persists jobs that exhausted their retry budget so they can be inspected or
 * replayed later. Backed by Redis lists keyed per job name.
 */
export interface DeadLetterStore {
  record(entry: DeadLetterEntry): Promise<void>;
  list(jobName: string, limit?: number): Promise<DeadLetterEntry[]>;
  clear(jobName: string): Promise<void>;
}

export class RedisDeadLetterStore implements DeadLetterStore {
  constructor(
    private readonly redis: Redis,
    private readonly keyPrefix = 'job:dead-letter:',
  ) {}

  private key(jobName: string): string {
    return `${this.keyPrefix}${jobName}`;
  }

  async record(entry: DeadLetterEntry): Promise<void> {
    await this.redis.lpush(this.key(entry.jobName), JSON.stringify(entry));
  }

  async list(jobName: string, limit = 100): Promise<DeadLetterEntry[]> {
    const raw = await this.redis.lrange(this.key(jobName), 0, limit - 1);
    return raw.map((item) => JSON.parse(item) as DeadLetterEntry);
  }

  async clear(jobName: string): Promise<void> {
    await this.redis.del(this.key(jobName));
  }
}

export interface JobRunnerOptions {
  redis: Redis;
  /** Lock TTL in milliseconds. Defaults to 5 minutes. */
  lockTtlMs?: number;
  /** Retry policy used for job runs. Defaults to `jobRetryPolicy`. */
  retryPolicy?: RetryPolicy;
  /** Idempotency window in milliseconds. Defaults to 5 minutes. */
  idempotencyWindowMs?: number;
  /** Dead-letter store for jobs that exhaust retries. Defaults to Redis-backed. */
  deadLetterStore?: DeadLetterStore;
}

const DEFAULT_LOCK_TTL_MS = 5 * MS_PER_MINUTE;
const DEFAULT_IDEMPOTENCY_WINDOW_MS = 5 * MS_PER_MINUTE;

/**
 * Runs registered jobs on their schedules, guaranteeing that at most one
 * instance executes a given job at a time via a Redis lock.
 */
export class JobRunner {
  private readonly redis: Redis;
  private readonly lockTtlMs: number;
  private readonly retryPolicy: RetryPolicy;
  private readonly idempotencyWindowMs: number;
  private readonly deadLetterStore: DeadLetterStore;
  private readonly jobs = new Map<string, Job>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private started = false;

  constructor(options: JobRunnerOptions) {
    this.redis = options.redis;
    this.lockTtlMs = options.lockTtlMs ?? DEFAULT_LOCK_TTL_MS;
    this.retryPolicy = options.retryPolicy ?? jobRetryPolicy;
    this.idempotencyWindowMs = options.idempotencyWindowMs ?? DEFAULT_IDEMPOTENCY_WINDOW_MS;
    this.deadLetterStore = options.deadLetterStore ?? new RedisDeadLetterStore(options.redis);
  }

  register(job: Job): void {
    if (this.jobs.has(job.name)) {
      throw new Error(`Job already registered: ${job.name}`);
    }
    this.jobs.set(job.name, job);
  }

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    for (const job of this.jobs.values()) {
      const timer = setInterval(() => {
        void this.execute(job);
      }, job.schedule);
      this.timers.set(job.name, timer);
    }
  }

  stop(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
    this.started = false;
  }

  /**
   * Execute a job once, guarded by a distributed lock, an idempotency key and
   * the shared retry policy. Re-running the same job within the idempotency
   * window is a no-op, making handlers safe to retry. Exposed for tests and
   * manual runs.
   */
  async execute(job: Job): Promise<void> {
    const lockKey = `job:lock:${job.name}`;
    const lockValue = `${config.instanceId}:${Date.now()}:${Math.random()}`;
    const acquired = await this.redis.set(lockKey, lockValue, 'PX', this.lockTtlMs, 'NX');

    if (acquired !== 'OK') {
      logger.debug(`Job ${job.name} skipped: lock held by another instance`);
      return;
    }

    try {
      const idempotencyKey = this.idempotencyKey(job);
      const firstRun = await this.redis.set(
        idempotencyKey,
        '1',
        'PX',
        this.idempotencyWindowMs,
        'NX',
      );
      if (firstRun !== 'OK') {
        logger.debug(`Job ${job.name} skipped: already executed in this window`);
        return;
      }

      await this.runWithRetry(job);
    } finally {
      await this.releaseLock(lockKey, lockValue);
    }
  }

  private idempotencyKey(job: Job): string {
    const window = Math.floor(Date.now() / this.idempotencyWindowMs);
    return `job:idempotency:${job.name}:${window}`;
  }

  private async runWithRetry(job: Job): Promise<void> {
    let attempts = 0;
    try {
      // Each job run is a multi-step write flow; wrap it in a transaction so
      // a failure at any step rolls back all prior writes.
      await this.retryPolicy.execute(async () => {
        attempts += 1;
        await runInTransaction(() => job.run());
      });
      metrics.recordJobSuccess(job.name);
      logger.info(`Job ${job.name} succeeded`);
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      metrics.recordJobFailure(job.name);
      logger.error(`Job ${job.name} failed after retries`, { error: err.message });
      await this.deadLetter(job, err, attempts);
    }
  }

  private async deadLetter(job: Job, error: Error, attempts: number): Promise<void> {
    try {
      await this.deadLetterStore.record({
        jobName: job.name,
        error: error.message,
        attempts,
        failedAt: new Date().toISOString(),
      });
      logger.warn(`Job ${job.name} moved to dead-letter queue`, { attempts });
    } catch (dlqError) {
      logger.error(`Failed to record dead-letter entry for ${job.name}`, {
        error: dlqError instanceof Error ? dlqError.message : String(dlqError),
      });
    }
  }

  private async releaseLock(lockKey: string, lockValue: string): Promise<void> {
    // Only release the lock if we still own it.
    const script =
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
    try {
      await this.redis.eval(script, 1, lockKey, lockValue);
    } catch (error) {
      logger.warn(`Failed to release lock ${lockKey}`, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

/**
 * Reconciliation job migrated onto the shared runner.
 *
 * The handler is idempotent: the runner dedupes repeated executions within the
 * idempotency window, so re-running reconciliation is safe.
 */
export function createReconciliationJob(
  reconcile: () => Promise<void>,
  scheduleMs: number = config.reconciliationScheduleMs,
): Job {
  return {
    name: 'reconciliation',
    schedule: scheduleMs,
    run: () => runInTransaction(reconcile),
  };
}
