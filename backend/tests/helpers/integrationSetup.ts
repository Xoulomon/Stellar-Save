/**
 * Per-worker integration setup (Issue #2270).
 *
 * Runs after the global setup has published the test database URL and
 * tests/setupEnv.ts has applied it to DATABASE_URL: apply migrations, wipe
 * any leftover rows, then seed the deterministic fixtures. Suites that
 * need a pristine-but-seeded database can therefore assert on SEED_*
 * constants directly.
 *
 * When the database was skipped (no Docker, no TEST_DATABASE_URL) every
 * database-backed suite is wrapped in `describeDb` and never reaches the
 * hooks below with a live client.
 */
import { afterAll, beforeAll } from '@jest/globals';

import { seedFixtures } from '../fixtures/seed';
import { disconnectPrisma, prisma } from '../../src/prisma_client';
import { applyMigrations, resetDatabase } from './integrationDatabase';

const skipped = (): boolean => process.env.TEST_DATABASE_SKIPPED === '1';

beforeAll(async () => {
  if (skipped()) return;
  applyMigrations();
  await resetDatabase();
  await seedFixtures(prisma);
}, 120_000);

afterAll(async () => {
  if (skipped()) return;
  await disconnectPrisma();
});
