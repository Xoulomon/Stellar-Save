// Import the validated config module first so that startup fails fast on
// missing or invalid environment variables before any other module loads.
import { config } from './config';

import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';
import { logger } from './lib/logger';
import { requestId } from './middleware/requestId';
import { errorMiddleware, notFoundMiddleware } from './lib/errorMiddleware';
import {
  requestBodyLimitMiddleware,
  requestLimitErrorMiddleware,
  requestTimeoutMiddleware,
} from './middleware/request_limits';
import { validationMiddleware } from './middleware/validationMiddleware';
import docsRouter from './docs';
import { rateLimiter } from './rate_limiter';
import { cacheService } from './cacheMiddleware';
import { ShutdownCoordinator, registerSignalHandlers } from './graceful_shutdown';
import { registerHealthRoutes } from './health';

async function bootstrap() {
  // Validate configuration on startup (fails fast if misconfigured)
  // The config module validates all environment variables using Zod schema
  logger.info('Validating environment configuration...', {
    nodeEnv: config.nodeEnv,
    port: config.port,
    stellarNetwork: config.stellar.network,
  });

  const app = await NestFactory.create(AppModule);

  // Request-ID propagation: assign/propagate a request id for every request
  // so it can be included in logs and error responses. Registered before all
  // routes so the correlation ID is available to the logger context.
  app.use(requestId);

  app.use(requestTimeoutMiddleware(config.request.timeoutMs));
  app.use(...requestBodyLimitMiddleware(config.request.bodyLimit));

  // Unified rate limiter (Redis-backed) applied to all API traffic.
  app.use(rateLimiter.middleware());

  // Single cache abstraction with centralized TTL/invalidation policy.
  app.use(cacheService.middleware());

  app.use(docsRouter);

  // Schema validation at the boundary (replaces ad hoc ValidationPipe usage).
  app.use(validationMiddleware);
  app.enableCors();

  // Consolidated error handling middleware (mounted last, after routes).
  app.use(requestLimitErrorMiddleware);
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  const port = config.port;
  await app.listen(port);

  // Register graceful shutdown resources with the coordinator.
  // Resources are resolved lazily/optionally so missing providers do not
  // break startup; the coordinator tolerates undefined resources.
  const coordinator = new ShutdownCoordinator();

  try {
    const httpServer = app.getHttpServer();
    if (httpServer) {
      coordinator.registerHttpServer(httpServer);
    }
  } catch (err) {
    logger.warn('HTTP server not available for shutdown registration', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // Ensure the Nest application itself is closed as part of the drain so
  // in-flight requests finish and resources are released cleanly.
  coordinator.registerApp(app);

  try {
    const wsGateway = app.get('WebSocketGateway', { strict: false });
    if (wsGateway) {
      coordinator.registerWebSocketGateway(wsGateway);
    }
  } catch {
    // WebSocket gateway is optional; ignore when not registered.
  }

  try {
    const redis = app.get('RedisService', { strict: false });
    if (redis) {
      coordinator.registerRedis(redis);
      // Wire the shared Redis client into the unified rate limiter and cache.
      rateLimiter.setStore(redis);
      cacheService.setStore(redis);
    }
  } catch {
    // Redis is optional; ignore when not registered.
  }

  try {
    const prisma = app.get('PrismaService', { strict: false });
    if (prisma) {
      coordinator.registerPrisma(prisma);
    }
  } catch {
    // Prisma is optional; ignore when not registered.
  }

  try {
    const workers = app.get('WorkersService', { strict: false });
    if (workers) {
      coordinator.registerWorkers(workers);
    }
  } catch {
    // Workers are optional; ignore when not registered.
  }

  registerSignalHandlers(coordinator);

  logger.info(`🚀 Stellar Save Backend is running on http://localhost:${port}`, {
    environment: config.nodeEnv,
    network: config.stellar.network,
  });

  return { app, coordinator };
}

if (require.main === module) {
  bootstrap().catch((err) => {
    logger.error('Fatal error during startup', {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  });
}

export { bootstrap };
