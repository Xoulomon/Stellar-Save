import cron from 'node-cron';

import { logger } from '../logger';
import { prisma } from '../prisma_client';
import { AnalyticsHandler } from './handlers/analytics.handler';
import { jobRetryPolicy } from '../lib/retry_policies';
import { runInTransaction } from '../lib/transaction';
import { config } from '../config';
import { jobQueue, JobQueue } from '../lib/job_queue';

export const ANALYTICS_RESYNC_JOB_NAME = 'analytics_resync';

let inFlight = false;

export interface AnalyticsResyncJobDeps {
  queue?: JobQueue;
  handler?: AnalyticsHandler;
}

export function startAnalyticsResyncJob(
  schedule = config.analyticsResyncSchedule,
  deps: AnalyticsResyncJobDeps = {},
): cron.ScheduledTask {
  const queue = deps.queue ?? jobQueue;
  const handler = deps.handler ?? new AnalyticsHandler(prisma);

  queue.register(ANALYTICS_RESYNC_JOB_NAME, async () => {
    await jobRetryPolicy.execute(() =>
      runInTransaction((tx) => handler.execute(25, tx)),
    );
  });

  const task = cron.schedule(schedule, async () => {
    if (inFlight) {
      logger.warn('Analytics resync job skipped: previous run still in flight');
      return;
    }

    inFlight = true;
    try {
      await queue.enqueue(ANALYTICS_RESYNC_JOB_NAME, {
        idempotencyKey: `${ANALYTICS_RESYNC_JOB_NAME}:${new Date().toISOString().slice(0, 13)}`,
      });
    } catch (error) {
      logger.error('Analytics resync job failed after retries', {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      inFlight = false;
    }
  });

  task.start();
  logger.info('Analytics resync job started', { schedule });
  return task;
}