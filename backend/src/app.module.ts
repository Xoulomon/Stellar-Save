import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { validateEnv } from './config';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuthModule } from './modules/auth/auth.module';
import { BackupModule } from './modules/backup/backup.module';
import { IndexerModule } from './modules/indexer/indexer.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { WebhookModule } from './modules/webhooks/webhook.module';
import { CacheModule } from './cacheMiddleware';
import { RateLimiterModule } from './rate_limiter';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validate: validateEnv,
    }),
    RateLimiterModule,
    CacheModule,
    WebhookModule,
    AuthModule,
    AnalyticsModule,
    BackupModule,
    IndexerModule,
    NotificationsModule,
  ],
})
export class AppModule {}