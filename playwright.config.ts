import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E configuration (root suites in tests/e2e).
 *
 * Project map — each flow lives in its own project so it can be run (and
 * debugged) in isolation while sharing the base config:
 *   chromium                  everything else
 *   join-and-contribute       join-contribute.spec.ts (wallet → join → contribute)
 *   payout                    payout.spec.ts (payout submit/validation)
 *   onboarding-group-creation onboarding-group-creation.spec.ts (Issue #2272)
 *   contribution-payout-cycle contribution-payout-cycle.spec.ts (Issue #2273)
 *
 * The dev server is the frontend Vite app on :5173 with mock group data
 * enabled (VITE_USE_MOCKS=true); the #2272/#2273 specs additionally run
 * against a local sandbox (mock Freighter wallet + intercepted API/RPC —
 * see tests/e2e/support/sandbox.ts), or against testnet when
 * E2E_MODE=testnet and a funded wallet is provided via E2E_BASE_URL.
 * Set E2E_BASE_URL to skip starting a local server entirely.
 */
// Specs that have a dedicated project below (excluded from `chromium`).
const PROJECT_SPECS = [
  'join-contribute',
  'payout',
  'onboarding-group-creation',
  'contribution-payout-cycle',
] as const;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: new RegExp(`(${PROJECT_SPECS.join('|')})\\.spec\\.ts`),
    },
    {
      name: 'join-and-contribute',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /join-contribute\.spec\.ts/,
    },
    {
      name: 'payout',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /payout\.spec\.ts/,
    },
    {
      name: 'onboarding-group-creation',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /onboarding-group-creation\.spec\.ts/,
    },
    {
      name: 'contribution-payout-cycle',
      use: { ...devices['Desktop Chrome'] },
      // Multi-user serial journey with shared sandbox state.
      testMatch: /contribution-payout-cycle\.spec\.ts/,
      fullyParallel: false,
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'npm --prefix frontend run dev',
        url: 'http://localhost:5173',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          VITE_USE_MOCKS: process.env.VITE_USE_MOCKS ?? 'true',
        },
      },
});
