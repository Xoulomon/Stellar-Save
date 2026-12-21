// backend/src/modules/webhooks/webhook.service.ts
import * as crypto from 'crypto';

import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import Redis from 'ioredis';

import { logger } from '../../logger';
import { MAX_ATTEMPTS, BASE_DELAY_MS } from '../../lib/webhook_retry';

import type { ConfigService } from '@nestjs/config';

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);
  private readonly webhookQueue: Queue;

  constructor(private configService: ConfigService) {
    const redisUrl = this.configService.get<string>('REDIS_URL');

    if (!redisUrl) {
      throw new Error('REDIS_URL environment variable is not defined');
    }

    this.webhookQueue = new Queue('webhook-delivery', {
      connection: new Redis(redisUrl),
      defaultJobOptions: {
        attempts: MAX_ATTEMPTS,
        backoff: { type: 'exponential', delay: BASE_DELAY_MS },
        removeOnComplete: true,
        removeOnFail: 100,
      },
    });
  }

  async registerWebhook(userId: string, data: { url: string; events: string[]; secret?: string }) {
    const secret = data.secret || crypto.randomBytes(32).toString('hex');

    // TODO(#2306): Add Prisma later
    logger.info(`Webhook registered for user ${userId}: ${data.url}`);
    return { id: 'temp-webhook-id', ...data, secret };
  }

  async getUserWebhooks(userId: string) {
    logger.info(`Fetching webhooks for user ${userId}`);
    return [];
  }

  async deleteWebhook(userId: string, webhookId: string) {
    logger.info(`Deleting webhook ${webhookId} for user ${userId}`);
    return { success: true };
  }

  async dispatchEvent(event: string, payload: Record<string, unknown>) {
    logger.info(`Event dispatched: ${event}`, payload);
    // TODO(#2306): Implement real logic with Prisma later
  }
}
