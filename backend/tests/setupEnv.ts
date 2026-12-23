/**
 * Jest `setupFiles` entry (referenced by jest.config.js).
 *
 * Runs before each test file's modules are evaluated, so it can seed the
 * environment variables that `src/config.ts` validates at import time.
 *
 * For integration runs, the global setup (tests/helpers/globalTestDatabase.ts)
 * writes the Testcontainers connection URL to the JSON file named by
 * TEST_DB_ENV_FILE; we pick it up here so the Prisma client (built lazily
 * from `config`) connects to the ephemeral database. When the variable is
 * absent (unit tests) the documented placeholder URL is used.
 */
import { existsSync, readFileSync } from 'node:fs';

const envFile = process.env.TEST_DB_ENV_FILE;
if (envFile && existsSync(envFile)) {
  try {
    const parsed = JSON.parse(readFileSync(envFile, 'utf8')) as {
      DATABASE_URL?: string;
      TEST_DATABASE_SKIPPED?: string;
    };
    if (parsed.DATABASE_URL) {
      process.env.DATABASE_URL = parsed.DATABASE_URL;
    }
    if (parsed.TEST_DATABASE_SKIPPED) {
      process.env.TEST_DATABASE_SKIPPED = parsed.TEST_DATABASE_SKIPPED;
    }
  } catch {
    // A malformed env file must not mask the real test failure; fall through
    // to the defaults below and let the integration setup report clearly.
  }
}

process.env.DATABASE_URL ??=
  'postgresql://stellar:stellar_dev@localhost:5432/stellar_save_test';
process.env.ADMIN_SECRET ??= 'test-admin-secret';
process.env.JWT_SECRET ??= 'test-jwt-secret-at-least-32-chars-long!!';
process.env.NODE_ENV ??= 'test';
