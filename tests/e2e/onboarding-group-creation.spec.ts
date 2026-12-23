/**
 * E2E: onboarding + group creation (Issue #2272).
 *
 * Drives the real UI with Playwright against a LOCAL SANDBOX (see
 * tests/e2e/support/sandbox.ts): a mock Freighter extension and
 * route-intercepted API/RPC, so no testnet funds or shared backend are
 * involved. Set E2E_MODE=testnet to run the same flows against the
 * public test network instead.
 *
 * Wallet state: the app's clickable connect button (WalletIntegration in
 * Header) is not mounted in the router yet, so sessions are established
 * through the exact storage contract `WalletConnectionProvider` writes on
 * connect (`swk_address` + `swk_wallet`) — see `prepareConnectedWallet`.
 * A seeded session is indistinguishable from a clicked one for every
 * consumer, including the ProtectedRoute guard.
 *
 * All selectors are stable `data-testid` hooks (no role/text coupling),
 * matching playwright.config.ts project `onboarding-group-creation`:
 *   npx playwright test --config=playwright.config.ts --project=onboarding-group-creation
 *
 * Note: the frontend group-creation call itself is still a stub
 * (frontend/src/utils/groupApi.ts, TODO #2306), so "creation" is asserted
 * at the UI contract level — wizard progression, review contents, and the
 * success state — which is exactly the surface #2306 must keep green when
 * the real Soroban invocation lands.
 */
import { test, expect, type Page } from '@playwright/test';

import {
  SANDBOX_ACCOUNTS,
  SandboxState,
  installSandboxRoutes,
  prepareConnectedWallet,
} from './support/sandbox';

async function fillBasics(page: Page): Promise<void> {
  await page.getByTestId('group-name').fill('E2E Savings Circle');
  await page.getByTestId('group-description').fill('Automated onboarding spec group');
}

test.describe('onboarding and group creation (local sandbox)', () => {
  let sandbox: SandboxState;

  test.beforeEach(async ({ page }) => {
    sandbox = new SandboxState();
    await installSandboxRoutes(page, sandbox);
    await prepareConnectedWallet(page, SANDBOX_ACCOUNTS.creator.publicKey);
  });

  test('a persisted wallet session unlocks protected pages', async ({ page }) => {
    await page.goto('/groups/create');
    await expect(page.getByTestId('create-group-page')).toBeVisible();
    await expect(page.getByTestId('create-group-step-1')).toBeVisible();
  });

  test('creates a group through the full wizard', async ({ page }) => {
    await page.goto('/groups/create');
    await expect(page.getByTestId('create-group-page')).toBeVisible();

    // Step 1: basics
    await fillBasics(page);
    await page.getByTestId('create-group-next').click();

    // Step 2: finances
    await expect(page.getByTestId('create-group-step-2')).toBeVisible();
    await page.getByTestId('contribution-amount').fill('50');
    await page.getByTestId('cycle-duration').selectOption('604800');
    await page.getByTestId('create-group-next').click();

    // Step 3: members
    await expect(page.getByTestId('create-group-step-3')).toBeVisible();
    await page.getByTestId('max-members').fill('8');
    await page.getByTestId('min-members').fill('2');
    await page.getByTestId('create-group-next').click();

    // Step 4: insurance (left disabled, the default)
    await expect(page.getByTestId('create-group-step-4')).toBeVisible();
    await expect(page.getByTestId('insurance-enabled')).not.toBeChecked();
    await page.getByTestId('create-group-next').click();

    // Step 5: review reflects exactly what was entered
    await expect(page.getByTestId('create-group-step-5')).toBeVisible();
    await expect(page.getByTestId('create-group-step-5')).toContainText('E2E Savings Circle');
    await expect(page.getByTestId('create-group-step-5')).toContainText('50 XLM');
    await expect(page.getByTestId('create-group-step-5')).toContainText('Weekly');

    await page.getByTestId('create-group-submit').click();
    await expect(page.getByTestId('group-created-success')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('group-created-success')).toContainText(/group created successfully/i);
  });

  test('blocks advancing with invalid step-1 data', async ({ page }) => {
    await page.goto('/groups/create');

    // Empty name/description: Next must not advance to step 2.
    await page.getByTestId('group-name').fill('ab');
    await page.getByTestId('create-group-next').click();

    await expect(page.getByTestId('create-group-step-1')).toBeVisible();
    await expect(page.getByTestId('create-group-step-2')).toHaveCount(0);
    await expect(page.getByTestId('create-group-submit')).toHaveCount(0);
  });

  test('back navigation returns to the previous step with data intact', async ({ page }) => {
    await page.goto('/groups/create');
    await fillBasics(page);
    await page.getByTestId('create-group-next').click();
    await expect(page.getByTestId('create-group-step-2')).toBeVisible();

    await page.getByTestId('create-group-back').click();
    await expect(page.getByTestId('create-group-step-1')).toBeVisible();
    await expect(page.getByTestId('group-name')).toHaveValue('E2E Savings Circle');
  });
});

test.describe('onboarding guards (no wallet)', () => {
  test('protected group creation redirects home when disconnected', async ({ page }) => {
    await page.goto('/groups/create');
    // ProtectedRoute sends unauthenticated users to the landing page.
    await expect(page).toHaveURL(/\/$/, { timeout: 10_000 });
    await expect(page.getByTestId('create-group-page')).toHaveCount(0);
  });

  test('a partial session (wallet without address) stays disconnected', async ({ page }) => {
    // WalletConnectionProvider only restores when BOTH swk_address and
    // swk_wallet are present — a half-written session must not unlock.
    await page.addInitScript(() => {
      window.localStorage.setItem('swk_wallet', 'freighter');
      window.localStorage.removeItem('swk_address');
    });
    await page.goto('/groups/create');
    await expect(page).toHaveURL(/\/$/, { timeout: 10_000 });
    await expect(page.getByTestId('create-group-page')).toHaveCount(0);
  });

  test('landing page stays reachable without a session', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('create-group-page')).toHaveCount(0);
    // Landing CTAs render (public onboarding surface).
    await expect(page.getByRole('button', { name: /connect wallet/i }).first()).toBeVisible();
  });
});
