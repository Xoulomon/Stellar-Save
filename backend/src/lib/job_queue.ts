/**
 * Minimal in-memory job queue used by scheduled jobs.
 * Supports: named registration (analytics), interval scheduling (warehouse),
 * and run-with-retry semantics (keeper) with a simple dead-letter hook.
 *
 * This is intentionally small and deterministic so jobs can be unit-tested
 * with fake timers.
 */
import { withRetry, type RetryOptions } from './retry_policies';

export interface DeadLetterRecord {
  jobName: string;
  error: string;
  attempts: number;
  failedAt: string;
  payload?: unknown;
}

export interface JobQueueLike {
  enqueue(name: string, payload?: Record<string, unknown>): Promise<void>;
  register?(name: string, handler: (payload?: unknown) => Promise<void>): void;
}

type RegisteredHandler = (payload?: unknown) => Promise<void>;

export class JobQueue {
  private readonly handlers = new Map<string, RegisteredHandler>();
  private timer?: NodeJS.Timeout;
  readonly name: string;
  readonly retryPolicy?: RetryOptions;
  private readonly onRetry?: (err: unknown, attempt: number) => void;
  private readonly onDeadLetter?: (err: unknown, attempts: number) => void;

  constructor(opts: { name: string; retryPolicy?: RetryOptions; onRetry?: (err: unknown, attempt: number) => void; onDeadLetter?: (err: unknown, attempts: number) => void; intervalMs?: number; deadLetter?: { enabled?: boolean; onDeadLetter?: (job: { id: string; payload: any }, err: Error) => void }; handler?: (job: { id: string; payload: any }) => Promise<void> }) {
    this.name = opts.name;
    this.retryPolicy = opts.retryPolicy;
    this.onRetry = opts.onRetry;
    this.onDeadLetter = opts.onDeadLetter;
    // warehouse-style constructor support
    this._intervalMs = opts.intervalMs;
    this._warehouseHandler = opts.handler;
    this._warehouseDlq = opts.deadLetter;
  }

  // --- warehouse-style API ---
  private _intervalMs?: number;
  private _warehouseHandler?: (job: { id: string; payload: any }) => Promise<void>;
  private _warehouseDlq?: { enabled?: boolean; onDeadLetter?: (job: { id: string; payload: any }, err: Error) => void };
  private _pending: Array<{ id: string; payload: any }> = [];

  enqueue(nameOrPayload: string | Record<string, unknown>, payload?: Record<string, unknown>): Promise<void> | void {
    if (typeof nameOrPayload === 'string') {
      const handler = this.handlers.get(nameOrPayload);
      if (!handler) return Promise.resolve();
      return handler(payload);
    }
    // warehouse-style payload enqueue
    const job = { id: `${this.name}-${Date.now()}-${Math.random()}`, payload: nameOrPayload };
    this._pending.push(job);
    return;
  }

  start(): void {
    if (this.timer || !this._intervalMs || !this._warehouseHandler) return;
    const tick = async () => {
      const job = this._pending.shift();
      if (!job) {
        // keep a window tick for interval semantics
        return;
      }
      try {
        await this._warehouseHandler!(job);
      } catch (err) {
        this._warehouseDlq?.onDeadLetter?.(job, err as Error);
      }
    };
    // run once for any already-enqueued job, then on interval
    void tick();
    this.timer = setInterval(() => {
      void tick();
    }, this._intervalMs);
  }

  // --- analytics-style API ---
  register(name: string, handler: RegisteredHandler): void {
    this.handlers.set(name, handler);
  }

  // --- keeper-style API ---
  schedule(cronOrMs: string, fn: () => void): void {
    // For tests we don't parse cron; expose a manual tick via runScheduled.
    this._scheduledFn = fn;
    // best-effort: if it looks like ms number, schedule it
    const ms = Number(cronOrMs);
    if (Number.isFinite(ms) && ms > 0) {
      this.timer = setInterval(fn, ms);
    }
  }
  private _scheduledFn?: () => void;
  runScheduled(): void {
    this._scheduledFn?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer as any);
    this.timer = undefined;
  }

  async run<T>(fn: () => Promise<T>, _meta?: Record<string, unknown>): Promise<{ ok: true; value: T } | { ok: false; error: unknown; attempts: number }> {
    let attempts = 0;
    const opts: RetryOptions = {
      ...(this.retryPolicy ?? { attempts: 1 }),
      onRetry: (err, attempt) => {
        attempts = attempt;
        this.onRetry?.(err, attempt);
      },
    };
    try {
      const value = await withRetry(async () => {
        attempts++;
        return fn();
      }, opts);
      return { ok: true, value };
    } catch (error) {
      this.onDeadLetter?.(error, attempts);
      return { ok: false, error, attempts };
    }
  }
}

export const jobQueue = new JobQueue({ name: 'default' });
