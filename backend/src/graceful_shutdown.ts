import { Server } from 'http';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import { WebSocketGateway } from './ws_gateway';
import { FraudDetectionWorker } from './fraud_detection_worker';
import { logger } from './logger';
import { config } from './config';

/**
 * A long-lived resource that participates in graceful shutdown.
 * Resources are started in registration order and stopped in reverse order.
 */
export interface Lifecycle {
  start(): Promise<void> | void;
  stop(timeoutMs: number): Promise<void> | void;
}

interface RegisteredResource {
  name: string;
  resource: Lifecycle;
}

/**
 * Upper bound for the entire shutdown sequence. Individual resources are
 * bounded by the per-resource timeout, but a global deadline guarantees the
 * process exits even if many resources each consume their full budget.
 */
const DEFAULT_GLOBAL_TIMEOUT_MS = 30_000;

/**
 * Default time allowed for in-flight HTTP requests to complete after new
 * connections are refused.
 */
const DEFAULT_DRAIN_TIMEOUT_MS = 10_000;

function defaultStopTimeoutMs(): number {
  return config.shutdownTimeoutMs;
}

function defaultGlobalTimeoutMs(): number {
  return config.shutdownGlobalTimeoutMs ?? DEFAULT_GLOBAL_TIMEOUT_MS;
}

export interface ShutdownCoordinatorOptions {
  /** Time allowed for in-flight HTTP requests to drain. */
  drainTimeoutMs?: number;
  /** Per-resource stop timeout. */
  stopTimeoutMs?: number;
  /** Upper bound for the whole shutdown sequence. */
  globalTimeoutMs?: number;
}

export class ShutdownCoordinator {
  private readonly resources: RegisteredResource[] = [];
  private readonly drainables: Array<{ name: string; drain: (timeoutMs: number) => Promise<void> }> = [];
  private readonly drainTimeoutMs: number;
  private readonly stopTimeoutMs: number;
  private readonly globalTimeoutMs: number;
  private shuttingDown = false;
  private shutdownPromise: Promise<void> | undefined;

  constructor(options: ShutdownCoordinatorOptions = {}) {
    this.drainTimeoutMs = options.drainTimeoutMs ?? DEFAULT_DRAIN_TIMEOUT_MS;
    this.stopTimeoutMs = options.stopTimeoutMs ?? defaultStopTimeoutMs();
    this.globalTimeoutMs = options.globalTimeoutMs ?? defaultGlobalTimeoutMs();
  }

  register(name: string, resource: Lifecycle): void {
    this.resources.push({ name, resource });
  }

  /**
   * Register a drain hook that is invoked (in registration order) before any
   * resource is stopped. Used to refuse new connections and wait for
   * in-flight work to complete.
   */
  registerDrainable(name: string, drain: (timeoutMs: number) => Promise<void>): void {
    this.drainables.push({ name, drain });
  }

  isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  async startAll(): Promise<void> {
    for (const { name, resource } of this.resources) {
      try {
        await resource.start();
      } catch (err) {
        logger.error(`Failed to start resource ${name}`, err);
        throw err;
      }
    }
  }

  /**
   * Stop all registered resources in reverse start order, each bounded by
   * `timeoutMs`, and the whole sequence bounded by `globalTimeoutMs`.
   * Resources that fail to stop in time are logged. Repeated calls return the
   * same in-flight promise so shutdown runs exactly once.
   */
  shutdown(
    timeoutMs: number = this.stopTimeoutMs,
    globalTimeoutMs: number = this.globalTimeoutMs,
  ): Promise<void> {
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }
    this.shuttingDown = true;
    this.shutdownPromise = this.runShutdown(timeoutMs, globalTimeoutMs);
    return this.shutdownPromise;
  }

  private async runShutdown(timeoutMs: number, globalTimeoutMs: number): Promise<void> {
    const failed: string[] = [];
    let globalTimer: NodeJS.Timeout | undefined;
    const globalDeadline = new Promise<never>((_, reject) => {
      globalTimer = setTimeout(
        () => reject(new Error(`Global shutdown timed out after ${globalTimeoutMs}ms`)),
        globalTimeoutMs,
      );
      globalTimer.unref?.();
    });

    const sequence = (async () => {
      for (const { name, drain } of this.drainables) {
        try {
          await drain(this.drainTimeoutMs);
        } catch (err) {
          logger.error(`Drain hook ${name} failed`, err);
        }
      }

      for (let i = this.resources.length - 1; i >= 0; i--) {
        const { name, resource } = this.resources[i];
        try {
          await this.stopWithTimeout(name, resource, timeoutMs);
        } catch (err) {
          failed.push(name);
          logger.error(`Resource ${name} did not stop within ${timeoutMs}ms`, err);
        }
      }
    })();

    try {
      await Promise.race([sequence, globalDeadline]);
    } catch (err) {
      logger.error('Global shutdown deadline exceeded', err);
    } finally {
      if (globalTimer) {
        clearTimeout(globalTimer);
      }
    }

    if (failed.length > 0) {
      logger.error(`Resources that did not stop cleanly: ${failed.join(', ')}`);
    }
  }

  private async stopWithTimeout(
    name: string,
    resource: Lifecycle,
    timeoutMs: number,
  ): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Timed out stopping ${name} after ${timeoutMs}ms`)),
        timeoutMs,
      );
    });

    try {
      await Promise.race([Promise.resolve(resource.stop(timeoutMs)), timeout]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
}

/**
 * Tracks active connections and in-flight requests for an HTTP server so that
 * shutdown can refuse new connections and wait for in-flight work to finish.
 */
export interface ConnectionTracker {
  /** Number of currently open connections. */
  activeConnections(): number;
  /** Number of currently in-flight requests. */
  activeRequests(): number;
  /** Stop accepting new connections and wait for in-flight work to drain. */
  drain(timeoutMs: number): Promise<void>;
  /** Force-close any remaining connections. */
  destroyAll(): void;
}

export function trackConnections(server: Server): ConnectionTracker {
  const sockets = new Set<import('net').Socket>();
  let inFlight = 0;

  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });

  server.on('request', (req, res) => {
    inFlight++;
    let done = false;
    const finish = () => {
      if (done) {
        return;
      }
      done = true;
      inFlight--;
    };
    res.once('finish', finish);
    res.once('close', finish);
    req.once('aborted', finish);
  });

  return {
    activeConnections: () => sockets.size,
    activeRequests: () => inFlight,
    drain: (timeoutMs: number) =>
      new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          clearInterval(poll);
          resolve();
        };

        const timer = setTimeout(() => {
          logger.warn(`HTTP drain timed out after ${timeoutMs}ms, closing remaining connections`);
          for (const socket of sockets) {
            socket.destroy();
          }
          finish();
        }, timeoutMs);
        timer.unref?.();

        const poll = setInterval(() => {
          if (inFlight === 0 && sockets.size === 0) {
            finish();
          }
        }, 10);
        poll.unref?.();

        // Stop accepting new connections immediately.
        server.close(() => {
          if (inFlight === 0) {
            finish();
          }
        });
      }),
    destroyAll: () => {
      for (const socket of sockets) {
        socket.destroy();
      }
    },
  };
}

/**
 * Wrap an HTTP server as a Lifecycle resource. When a connection tracker is
 * supplied, the server is drained (new connections refused, in-flight requests
 * allowed to finish) before the socket is closed.
 */
export function httpServerLifecycle(server: Server, tracker?: ConnectionTracker): Lifecycle {
  return {
    start: () => undefined,
    stop: (timeoutMs: number) => {
      if (tracker) {
        return tracker.drain(timeoutMs);
      }
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) {
            return;
          }
          settled = true;
          reject(new Error('HTTP server close timed out'));
        }, timeoutMs);
        timer.unref?.();

        server.close((err) => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        });
      });
    },
  };
}

/**
 * Wrap a Prisma client as a Lifecycle resource.
 */
export function prismaLifecycle(prisma: PrismaClient): Lifecycle {
  return {
    start: () => undefined,
    stop: () => prisma.$disconnect(),
  };
}

/**
 * Wrap a Redis client as a Lifecycle resource.
 */
export function redisLifecycle(redis: Redis): Lifecycle {
  return {
    start: () => undefined,
    stop: () => redis.quit().then(() => undefined),
  };
}

/**
 * Wrap the WebSocket gateway as a Lifecycle resource.
 */
export function wsGatewayLifecycle(gateway: WebSocketGateway): Lifecycle {
  return {
    start: () => gateway.start(),
    stop: () => gateway.stop(),
  };
}

/**
 * Wrap a worker as a Lifecycle resource.
 */
export function workerLifecycle(worker: FraudDetectionWorker): Lifecycle {
  return {
    start: () => worker.start(),
    stop: () => worker.stop(),
  };
}

/**
 * Build the coordinator with every long-lived resource registered.
 */
export function createShutdownCoordinator(deps: {
  server: Server;
  wsGateway: WebSocketGateway;
  redis: Redis;
  prisma: PrismaClient;
  workers: FraudDetectionWorker[];
  drainTimeoutMs?: number;
  stopTimeoutMs?: number;
  globalTimeoutMs?: number;
}): ShutdownCoordinator {
  const coordinator = new ShutdownCoordinator({
    drainTimeoutMs: deps.drainTimeoutMs,
    stopTimeoutMs: deps.stopTimeoutMs,
    globalTimeoutMs: deps.globalTimeoutMs,
  });
  const tracker = trackConnections(deps.server);
  coordinator.registerDrainable('http-server', (timeoutMs) => tracker.drain(timeoutMs));
  coordinator.register('http-server', httpServerLifecycle(deps.server, tracker));
  coordinator.register('ws-gateway', wsGatewayLifecycle(deps.wsGateway));
  coordinator.register('redis', redisLifecycle(deps.redis));
  coordinator.register('prisma', prismaLifecycle(deps.prisma));
  deps.workers.forEach((worker, index) => {
    coordinator.register(`worker-${index}`, workerLifecycle(worker));
  });
  return coordinator;
}

let coordinator: ShutdownCoordinator | undefined;
let signalHandlersRegistered = false;

export function setShutdownCoordinator(c: ShutdownCoordinator): void {
  coordinator = c;
}

/**
 * Register SIGTERM/SIGINT handlers. Registration is idempotent: repeated calls
 * are no-ops, and repeated signals during an in-flight shutdown are ignored.
 */
export function registerSignalHandlers(): void {
  if (signalHandlersRegistered) {
    return;
  }
  signalHandlersRegistered = true;

  let handling = false;
  const handle = (signal: NodeJS.Signals) => {
    if (handling) {
      logger.warn(`Received ${signal} during shutdown, ignoring`);
      return;
    }
    handling = true;
    logger.info(`Received ${signal}, starting graceful shutdown`);

    if (!coordinator) {
      logger.error('No shutdown coordinator registered');
      process.exit(1);
    }

    coordinator
      .shutdown()
      .then(() => process.exit(0))
      .catch((err) => {
        logger.error('Graceful shutdown failed', err);
        process.exit(1);
      });
  };

  process.on('SIGTERM', handle);
  process.on('SIGINT', handle);
}

/**
 * Reset module-level signal handler state. Intended for tests only.
 */
export function resetSignalHandlersForTests(): void {
  if (signalHandlersRegistered) {
    process.removeAllListeners('SIGTERM');
    process.removeAllListeners('SIGINT');
  }
  signalHandlersRegistered = false;
  coordinator = undefined;
}
