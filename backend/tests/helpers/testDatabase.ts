/**
 * Ephemeral PostgreSQL for integration tests (Issue #2270).
 *
 * Preferred path: a Testcontainers PostgreSQL container, started once per
 * Jest integration run by the global setup and torn down afterwards.
 * Fallback path: an operator-provided `TEST_DATABASE_URL` (e.g. a CI service
 * container or a local docker-compose database) — no container is started.
 *
 * When neither Docker nor `TEST_DATABASE_URL` is available the suite is
 * skipped (see `describeDb`) instead of failing, so unit runs on machines
 * without Docker stay green; CI runners always provide Docker.
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const TEST_DATABASE_NAME = 'stellar_save_test';
export const TEST_POSTGRES_IMAGE = 'postgres:16-alpine';

export interface TestDatabaseHandle {
  /** Connection URL to expose as DATABASE_URL for the suite. */
  connectionUri: string;
  /** 'testcontainers' when we started a container, 'env' for TEST_DATABASE_URL. */
  source: 'testcontainers' | 'env';
  stop: () => Promise<void>;
}

export class DockerUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DockerUnavailableError';
  }
}

/** Well-known Docker Desktop / Colima / OrbStack socket locations. */
export function dockerSocketCandidates(
  home: string = homedir(),
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (platform === 'win32') return [];
  return [
    env.DOCKER_HOST?.startsWith('unix://')
      ? env.DOCKER_HOST.slice('unix://'.length)
      : '',
    '/var/run/docker.sock',
    path.join(home, '.docker/run/docker.sock'),
    path.join(home, '.colima/default/docker.sock'),
    path.join(home, '.orbstack/run/docker.sock'),
  ].filter(Boolean);
}

/**
 * Synchronous, dependency-free Docker reachability probe.
 * A `tcp://` DOCKER_HOST is assumed reachable (the container start will
 * surface a concrete connection error if it is not).
 */
export function hasDockerAccess(
  env: NodeJS.ProcessEnv = process.env,
  socketExists: (p: string) => boolean = existsSync,
): boolean {
  if (env.DOCKER_HOST?.startsWith('tcp://') || env.DOCKER_HOST?.startsWith('ssh://')) {
    return true;
  }
  return dockerSocketCandidates(homedir(), process.platform, env).some((socket) => socketExists(socket));
}

/** Operator-provided database URL, if any. */
export function resolveEnvDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const value = env.TEST_DATABASE_URL?.trim();
  return value ? value : undefined;
}

/**
 * Starts the test database according to the rules described at the top of
 * this file. The caller is responsible for `stop()` (global teardown).
 */
export async function startTestDatabase(
  env: NodeJS.ProcessEnv = process.env,
  deps: { dockerAvailable?: (env: NodeJS.ProcessEnv) => boolean } = {},
): Promise<TestDatabaseHandle> {
  const envUrl = resolveEnvDatabaseUrl(env);
  if (envUrl) {
    return { connectionUri: envUrl, source: 'env', stop: async () => undefined };
  }

  if (!(deps.dockerAvailable ?? hasDockerAccess)(env)) {
    throw new DockerUnavailableError(
      'No Docker socket found and TEST_DATABASE_URL is not set. ' +
        'Start Docker (or Colima/Docker Desktop) or export TEST_DATABASE_URL ' +
        `to run the integration suite. Looked for: ${dockerSocketCandidates().join(', ') || '(no unix sockets on this platform)'}`,
    );
  }

  // Colima exposes its Docker socket over virtiofs, which cannot be mounted
  // into the Ryuk reaper container; disabling Ryuk on Colima avoids a hard
  // failure there (containers are still stopped by our global teardown).
  if (process.env.DOCKER_HOST?.includes('.colima')) {
    process.env.TESTCONTAINERS_RYUK_DISABLED ??= 'true';
  }

  // Loaded lazily so unit tests that never touch a container do not need the
  // (heavy) testcontainers client, and a missing install reports clearly.
  let containerModule: typeof import('@testcontainers/postgresql');
  try {
    containerModule = await import('@testcontainers/postgresql');
  } catch (cause) {
    throw new DockerUnavailableError(
      `@testcontainers/postgresql is not installed; run \`npm install\` in backend/. (${String(cause)})`,
    );
  }

  const container = await new containerModule.PostgreSqlContainer(TEST_POSTGRES_IMAGE)
    .withDatabase(TEST_DATABASE_NAME)
    .withUsername('stellar')
    .withPassword('stellar_dev')
    .start();

  return {
    connectionUri: container.getConnectionUri(),
    source: 'testcontainers',
    stop: async () => {
      await container.stop();
    },
  };
}
