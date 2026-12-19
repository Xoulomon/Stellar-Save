// Imported first so env validation runs before any other module initializes.
import { config } from './config';
import { logger } from './lib/logger';
import { requestId } from './middleware/requestId';
import { errorMiddleware, notFoundMiddleware } from './middleware/error';
import { bootstrapKeys } from './key_rotation_service';
import { rateLimiter } from './rate_limiter';
import { cacheService } from './cacheMiddleware';
import { notificationsModule } from './modules/notifications';
import { analyticsModule } from './modules/analytics';
import { usersModule } from './modules/users';
import { groupsModule } from './modules/groups';

const PORT = config.port;

/**
 * Builds the list of shutdown hooks for the backend service.
 * Hooks are executed in reverse registration order by the coordinator.
 */
export function buildShutdownHooks(): ShutdownHook[] {
  return [
    {
      name: 'http-server',
      handler: async () => {
        logger.info('closing http server', { hook: 'http-server' });
      },
    },
    {
      name: 'database',
      handler: async () => {
        logger.info('closing database connections', { hook: 'database' });
      },
    },
  ];
}

/**
 * Starts the backend service.
 * Throws on bootstrap failure so the caller can exit cleanly.
 */
export async function start(
  coordinator: ShutdownCoordinator = new ShutdownCoordinator(),
): Promise<ShutdownCoordinator> {
  logger.info('backend service starting', { port: PORT });

  await bootstrapKeys();

  // Initialize shared infrastructure before serving traffic.
  await rateLimiter.init();
  await cacheService.init();

  // Domain modules are registered in dependency order: users and groups first,
  // then notifications and analytics which depend on them.
  await usersModule.init();
  await groupsModule.init();
  await notificationsModule.init();
  await analyticsModule.init();

  for (const hook of buildShutdownHooks()) {
    coordinator.register(hook);
  }

  logger.info('backend service started', { port: PORT });

  return coordinator;
}

/**
 * Wires up startup and graceful shutdown. Exposed for unit testing.
 */
export async function bootstrap(): Promise<void> {
  const coordinator = new ShutdownCoordinator();

  registerSignalHandlers(coordinator, {
    onError: (error: unknown) => {
      logger.error('graceful shutdown failed', { error });
    },
  });

  try {
    await start(coordinator);
  } catch (error: unknown) {
    logger.error('backend service failed to start', { error });
    // Ensure any partially-initialized resources are released.
    await coordinator.shutdown('startup-failure').catch((shutdownError: unknown) => {
      logger.error('cleanup after startup failure failed', { error: shutdownError });
    });
    process.exit(1);
  }
}

bootstrap().catch((error: unknown) => {
  logger.error('backend service failed to start', { error });
  process.exit(1);
});

/**
 * Builds the ordered cross-cutting middleware chain.
 * Order matters: correlation/request ID first, then route handlers,
 * then the not-found handler, and finally the single central error handler.
 */
export function buildMiddlewareChain(routeHandlers: RequestHandler[] = []): RequestHandler[] {
  return [requestId, ...routeHandlers, notFoundMiddleware, errorMiddleware];
}

export { start, requestId, errorMiddleware, notFoundMiddleware, rateLimiter, cacheService };
