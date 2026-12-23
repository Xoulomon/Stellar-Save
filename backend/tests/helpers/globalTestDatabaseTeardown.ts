import type { TestDatabaseHandle } from './testDatabase';

declare global {
  var __stellarSaveTestDatabase: TestDatabaseHandle | undefined;
}

/** Jest global teardown: stops the Testcontainers PostgreSQL started by globalTestDatabase.ts. */
export default async function globalTeardown(): Promise<void> {
  const handle = globalThis.__stellarSaveTestDatabase;
  if (handle?.source === 'testcontainers') {
    await handle.stop();
  }
  globalThis.__stellarSaveTestDatabase = undefined;
}
