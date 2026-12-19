import cron from 'node-cron';

import { logger } from '../logger';
import { prisma } from '../prisma_client';
import { AnalyticsHandler } from './handlers/analytics.handler';
import { jobRetryPolicy } from '../lib/retry_policies';
import { runInTransaction } from '../lib/transaction';
import { config } from '../config';

let inFlight = false;

export function startAnalyticsResyncJob(schedule = config.analyticsResyncSchedule): cron.ScheduledTask {
  const handler = new AnalyticsHandler(prisma);

  const task = cron.schedule(schedule, async () => {
    if (inFlight) {
      logger.warn('Analytics resync job skipped: previous run still in flight');
      return;
    }

    inFlight = true;
    try {
      await jobRetryPolicy.execute(() =>
        runInTransaction((tx) => handler.execute(25, tx)),
      );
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