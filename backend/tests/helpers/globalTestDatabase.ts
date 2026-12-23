/**
 * Jest global setup/teardown for the integration config (Issue #2270).
 *
 * Starts ONE ephemeral PostgreSQL (Testcontainers, or TEST_DATABASE_URL when
 * provided) for the whole run, publishes its URL through a JSON env file that
 * tests/setupEnv.ts reads, and stops the container in teardown.
 *
 * When Docker is unavailable and no TEST_DATABASE_URL is set, the run is
 * marked skipped (TEST_DATABASE_SKIPPED=1) instead of failing: integration
 * suites use `describeDb`, and unit suites (which do not load this setup)
 * are unaffected. Set TEST_DB_REQUIRE_DOCKER=1 in CI to make a missing
 * Docker daemon a hard failure.
 */
import { tmpdir } from 'node:os';
import path from 'node:path';
import { writeFileSync } from 'node:fs';

import { DockerUnavailableError, startTestDatabase, type TestDatabaseHandle } from './testDatabase';

declare global {
  var __stellarSaveTestDatabase: TestDatabaseHandle | undefined;
}

export function testDbEnvFilePath(): string {
  return (
    process.env.TEST_DB_ENV_FILE ??
    path.join(tmpdir(), 'stellar-save-test-db-env.json')
  );
}

export default async function globalSetup(): Promise<void> {
  const envFile = testDbEnvFilePath();
  process.env.TEST_DB_ENV_FILE = envFile;

  try {
    const handle = await startTestDatabase();
    globalThis.__stellarSaveTestDatabase = handle;
    writeFileSync(
      envFile,
      JSON.stringify({ DATABASE_URL: handle.connectionUri, TEST_DB_ENV_FILE: envFile }),
    );
    // eslint-disable-next-line no-console
    console.log(`[integration] test database (${handle.source}) ready`);
  } catch (error) {
    const unavailable = error instanceof DockerUnavailableError;
    if (!unavailable || process.env.TEST_DB_REQUIRE_DOCKER === '1') {
      throw error;
    }
    writeFileSync(
      envFile,
      JSON.stringify({ TEST_DATABASE_SKIPPED: '1', TEST_DB_ENV_FILE: envFile }),
    );
    // eslint-disable-next-line no-console
    console.warn(
      `[integration] skipping database suites: ${(error as Error).message}`,
    );
  }
}

