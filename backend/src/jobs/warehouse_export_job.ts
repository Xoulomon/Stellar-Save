/**
 * Job scheduler for warehouse export.
 * Separates job scheduling from handler logic.
 *
 * Idempotency & retry:
 * - Guards against overlapping runs (a run in progress prevents a new one).
 * - Skips exports for a window that has already been exported successfully.
 * - Routes retries through the shared `jobRetryPolicy` from `lib/retry_policies`.
 */
import { S3Client } from '@aws-sdk/client-s3';

import { config } from '../config';
import { logger } from '../logger';
import { jobRetryPolicy } from '../lib/retry_policies';
import { runInTransaction } from '../lib/transactions';
import { JobQueue, type JobQueueOptions } from '../lib/job_queue';
import { WarehouseHandler } from './handlers/warehouse.handler';
import { MS_PER_HOUR } from '../lib/time-units';

let queue: JobQueue | null = null;
let running = false;
let lastExportedWindow: string | null = null;

/**
 * Computes a stable identifier for the export window based on the interval.
 * Two runs within the same window are considered duplicates.
 */
export function computeExportWindow(now: number, intervalMs: number): string {
  const windowIndex = Math.floor(now / intervalMs);
  return `window-${windowIndex}`;
}

/**
 * Resets internal state. Intended for tests.
 */
export function resetWarehouseExportJobState(): void {
  running = false;
  lastExportedWindow = null;
  queue = null;
}

export function startWarehouseExportJob(opts: {
  intervalMs?: number;
  bucket?: string;
  region?: string;
  alertWebhook?: string;
}): void {
  const bucket = opts.bucket || config.backup.bucket;
  const intervalMs = opts.intervalMs ?? MS_PER_HOUR;

  const s3 = new S3Client({ region: opts.region || config.aws.region });
  const handler = new WarehouseHandler({
    s3Client: s3,
    bucket,
    alertWebhook: opts.alertWebhook || config.backup.alertWebhookUrl,
  });

  const queueOptions: JobQueueOptions = {
    name: 'warehouse-export',
    intervalMs,
    retryPolicy: jobRetryPolicy,
    deadLetter: {
      enabled: true,
      onDeadLetter: (job, err) => {
        logger.error(
          `[warehouse-job] Dead-lettered job ${job.id} (window ${job.payload.window}) after retries`,
          err,
        );
      },
    },
    handler: async (job) => {
      if (running) {
        logger.warn('[warehouse-job] Skipping run: previous export still in progress');
        return;
      }

      const window = job.payload.window as string;
      if (lastExportedWindow === window) {
        logger.info(`[warehouse-job] Skipping run: window ${window} already exported`);
        return;
      }

      running = true;
      try {
        await jobRetryPolicy.execute(() =>
          runInTransaction(async () => {
            await handler.execute();
            lastExportedWindow = window;
          }),
        );
      } catch (err) {
        logger.error('[warehouse-job] Export failed after retries', err);
      } finally {
        running = false;
      }
    },
  };

  queue = new JobQueue(queueOptions);
  queue.enqueue({ window: computeExportWindow(Date.now(), intervalMs) });
  queue.start();
  logger.info(`[warehouse-job] Scheduled every ${intervalMs / 1000}s → s3://${bucket}`);
}

export function stopWarehouseExportJob(): void {
  if (queue) {
    queue.stop();
    queue = null;
  }
}