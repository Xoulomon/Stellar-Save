import { AnalyticsService } from './analytics_service';
import { logger } from './logger';
import * as redis from './redis';

import type { PrismaClient } from './generated/prisma/client';
import { MS_PER_DAY } from './lib/time-units';

export class AnalyticsAggregator {
  private prisma: PrismaClient;
  private analyticsService: AnalyticsService;
  private aggregationInterval: ReturnType<typeof setInterval> | null = null;
  private aggregationIntervalMs = MS_PER_DAY; // 24 hours by default

  constructor(prisma: PrismaClient, intervalMs?: number, analyticsService?: AnalyticsService) {
    this.prisma = prisma;
    this.analyticsService = analyticsService ?? new AnalyticsService(prisma);
    if (intervalMs) {
      this.aggregationIntervalMs = intervalMs;
    }
  }

  /**
   * Start the aggregation job (runs periodically)
   */
  start(): void {
    if (this.aggregationInterval) {
      logger.warn('Aggregation job already running');
      return;
    }

    // Run immediately on start
    this.runAggregation();

    // Then run on interval
    this.aggregationInterval = setInterval(() => {
      this.runAggregation();
    }, this.aggregationIntervalMs);

    logger.info(`Analytics aggregation job started (interval: ${this.aggregationIntervalMs}ms)`);
  }

  /**
   * Stop the aggregation job
   */
  stop(): void {
    if (this.aggregationInterval) {
      clearInterval(this.aggregationInterval);
      this.aggregationInterval = null;
      logger.info('Analytics aggregation job stopped');
    }
  }

  /**
   * Run aggregation manually
   */
  async runAggregation(): Promise<void> {
    try {
      logger.info('Starting analytics aggregation...');

      const startTime = Date.now();

      // Aggregate for yesterday (in case today isn't complete)
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(0, 0, 0, 0);

      await this.analyticsService.aggregatePlatformMetrics(yesterday);
      await this.analyticsService.aggregateUserMetrics(yesterday);
      await this.analyticsService.aggregateGroupMetrics(yesterday);

      const duration = Date.now() - startTime;
      logger.info(`Analytics aggregation completed in ${duration}ms`);

      // Clear related caches
      await redis.delPattern('platform_stats:*');
      await redis.delPattern('platform_trends:*');
      await redis.delPattern('user_stats:*');
      await redis.delPattern('group_stats:*');
    } catch (error) {
      logger.error('Error running analytics aggregation:', error);
    }
  }

  /**
   * Aggregate platform-wide metrics.
   *
   * Delegates to the canonical implementation in `analytics_service` so the
   * aggregation logic lives in exactly one place.
   */
  async aggregatePlatformMetrics(date: Date): Promise<void> {
    await this.analyticsService.aggregatePlatformMetrics(date);
  }

  /**
   * Aggregate user-specific metrics.
   *
   * Delegates to the canonical implementation in `analytics_service` so the
   * aggregation logic lives in exactly one place.
   */
  async aggregateUserMetrics(date: Date): Promise<void> {
    await this.analyticsService.aggregateUserMetrics(date);
  }

  /**
   * Aggregate group-specific metrics.
   *
   * Delegates to the canonical implementation in `analytics_service` so the
   * aggregation logic lives in exactly one place.
   */
  async aggregateGroupMetrics(date: Date): Promise<void> {
    await this.analyticsService.aggregateGroupMetrics(date);
  }
}