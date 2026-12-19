import { Global, Module, Logger } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { validateEnv } from './config';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuthModule } from './modules/auth/auth.module';
import { BackupModule } from './modules/backup/backup.module';
import { GroupsModule } from './modules/groups/groups.module';
import { IndexerModule } from './modules/indexer/indexer.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { UsersModule } from './modules/users/users.module';
import { WebhookModule } from './modules/webhooks/webhook.module';
import { CacheModule } from './cacheMiddleware';
import { RateLimiterModule } from './rate_limiter';
import { PrismaService } from './prisma/prisma.service';
import { AppLoggerService } from './common/logger/app-logger.service';
import { validateConfig } from './config/validate-config';

/**
 * Global providers for dependency injection.
 *
 * Consumers should constructor-inject `PrismaService`, `ConfigService`, and
 * `AppLoggerService` instead of importing module-level singletons.
 */
@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validate: (config: Record<string, unknown>) => {
        const validated = validateConfig(config);
        return validateEnv(validated as Record<string, unknown>);
      },
    }),
    RateLimiterModule,
    CacheModule,
  ],
  providers: [
    PrismaService,
    AppLoggerService,
    {
      provide: Logger,
      useExisting: AppLoggerService,
    },
  ],
  exports: [PrismaService, AppLoggerService, Logger],
})
export class CoreModule {}

@Module({
  imports: [
    CoreModule,
    WebhookModule,
    AuthModule,
    UsersModule,
    GroupsModule,
    AnalyticsModule,
    BackupModule,
    IndexerModule,
    NotificationsModule,
  ],
})
export class AppModule {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly logger: AppLoggerService,
  ) {
    this.logger.setContext(AppModule.name);
    this.logger.log(
      `AppModule initialized (env=${this.config.get<string>('NODE_ENV') ?? 'development'})`,
    );
  }

  async onModuleInit(): Promise<void> {
    await this.prisma.connect();
    this.logger.log('Prisma connection established');
  }

  async onModuleDestroy(): Promise<void> {
    await this.prisma.disconnect();
    this.logger.log('Prisma connection closed');
  }
}
