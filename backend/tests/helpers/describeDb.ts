/**
 * `describe` that skips when the integration database is unavailable
 * (no Docker socket and no TEST_DATABASE_URL — see testDatabase.ts).
 * The flag is written into the env file by the global setup and read by
 * tests/setupEnv.ts before any test module is evaluated.
 */
export const describeDb: typeof describe =
  process.env.TEST_DATABASE_SKIPPED === '1' ? describe.skip : describe;
