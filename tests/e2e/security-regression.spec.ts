/**
 * Security regression suite (Issue #2288 / #102).
 *
 * Maps to past findings:
 * - AuthZ bypass: protected routes must not render for unauthenticated or
 *   tampered/partial sessions (ProtectedRoute redirect). Covered by
 *   "authz-bypass" cases below.
 * - Injection (XSS/SQLi-shaped payloads): user-supplied strings must be
 *   rendered as text, never executed or breaking the DOM; oversized input is
 *   bounded by UI validation. Covered by "injection" cases.
 * - Overflow / boundary abuse: extreme numeric and length inputs must be
 *   rejected by client-side validation and must not advance privileged flows.
 *   Covered by "overflow" cases.
 *
 * Runs locally with the sandboxed Playwright config (no testnet funds):
 *   npx playwright test --config=playwright.config.ts --project=onboarding-group-creation tests/e2e/security-regression.spec.ts
 */
import { test, expect, type Page } from '@playwright/test';

import {
  SANDBOX_ACCOUNTS,
  SandboxState,
  installSandboxRoutes,
  prepareConnectedWallet,
} from './support/sandbox';

async function gotoCreate(page: Page): Promise<void> {
  await page.goto('/groups/create');
  await expect(page.getByTestId('create-group-page')).toBeVisible();
}

test.describe('security regression - authz bypass', () => {
  test('unauthenticated user cannot access protected create-group route', async ({ page }) => {
    await page.goto('/groups/create');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('create-group-page')).toHaveCount(0);
  });

  test('tampered session (address only, no wallet id) does not grant access', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('swk_address', 'G'.padEnd(56, 'A'));
      localStorage.removeItem('swk_wallet');
    });
    await page.goto('/groups/create');
    await expect(page).toHaveURL(/\/$/);
  });

  test('tampered session (wallet id only, no address) does not grant access', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('swk_wallet', 'freighter');
      localStorage.removeItem('swk_address');
    });
    await page.goto('/groups/create');
    await expect(page).toHaveURL(/\/$/);
  });

  test('cleared session after load loses protected access on next navigation', async ({ page }) => {
    await prepareConnectedWallet(page, SANDBOX_ACCOUNTS.creator.publicKey);
    await gotoCreate(page);
    await page.evaluate(() => {
      localStorage.removeItem('swk_address');
      localStorage.removeItem('swk_wallet');
    });
    await page.goto('/groups/create');
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('security regression - injection payloads', () => {
  let sandbox: SandboxState;
  test.beforeEach(async ({ page }) => {
    sandbox = new SandboxState();
    await installSandboxRoutes(page, sandbox);
    await prepareConnectedWallet(page, SANDBOX_ACCOUNTS.creator.publicKey);
  });

  test('script/HTML injection in group name is rendered as text (no execution)', async ({ page }) => {
    await gotoCreate(page);
    const payload = '<script>window.__xss=1</script>';
    await page.getByTestId('group-name').fill(payload);
    await page.getByTestId('group-description').fill('safe description');
    // value stays in the input as text; no script executed
    await expect(page.getByTestId('group-name')).toHaveValue(payload);
    const xss = await page.evaluate(() => (window as any).__xss);
    expect(xss).toBeUndefined();
    // attempt to advance - either blocked by validation or shown as text; never executed
    await page.getByTestId('create-group-next').click();
    const xssAfter = await page.evaluate(() => (window as any).__xss);
    expect(xssAfter).toBeUndefined();
  });

  test('SQL/NoSQL-shaped payload does not break wizard state', async ({ page }) => {
    await gotoCreate(page);
    const payload = "'; DROP TABLE groups; --";
    await page.getByTestId('group-name').fill(payload);
    await page.getByTestId('group-description').fill('{"$gt":""} OR 1=1');
    await page.getByTestId('create-group-next').click();
    // wizard either stays (validation) or advances with values preserved as literal text;
    // critically it must not crash/navigate away unexpectedly.
    await expect(page.getByTestId('create-group-page')).toBeVisible();
    const nameValue = await page.getByTestId('group-name').inputValue().catch(() => null);
    if (nameValue !== null) {
      expect(nameValue).toContain('DROP TABLE');
    }
  });
});

test.describe('security regression - overflow / boundary abuse', () => {
  let sandbox: SandboxState;
  test.beforeEach(async ({ page }) => {
    sandbox = new SandboxState();
    await installSandboxRoutes(page, sandbox);
    await prepareConnectedWallet(page, SANDBOX_ACCOUNTS.creator.publicKey);
  });

  test('oversized name is rejected and does not advance', async ({ page }) => {
    await gotoCreate(page);
    await page.getByTestId('group-name').fill('A'.repeat(500));
    await page.getByTestId('group-description').fill('ok');
    await page.getByTestId('create-group-next').click();
    await expect(page.getByTestId('create-group-step-1')).toBeVisible();
    await expect(page.getByTestId('create-group-step-2')).toHaveCount(0);
  });

  test('negative/overflow numeric amounts are rejected', async ({ page }) => {
    await gotoCreate(page);
    await page.getByTestId('group-name').fill('Overflow Test');
    await page.getByTestId('group-description').fill('desc');
    await page.getByTestId('create-group-next').click();
    await expect(page.getByTestId('create-group-step-2')).toBeVisible();

    await page.getByTestId('contribution-amount').fill('-99999999999999999999');
    await page.getByTestId('create-group-next').click();
    // must not advance to members step with an invalid amount
    await expect(page.getByTestId('create-group-step-2')).toBeVisible();
  });

  test('excessive member count is rejected', async ({ page }) => {
    await gotoCreate(page);
    await page.getByTestId('group-name').fill('Overflow Members');
    await page.getByTestId('group-description').fill('desc');
    await page.getByTestId('create-group-next').click();
    await page.getByTestId('contribution-amount').fill('10');
    await page.getByTestId('create-group-next').click();
    await expect(page.getByTestId('create-group-step-3')).toBeVisible();

    await page.getByTestId('max-members').fill('999999999');
    await page.getByTestId('create-group-next').click();
    // should not reach review with absurd member count
    const onStep4 = await page.getByTestId('create-group-step-4').isVisible().catch(() => false);
    const onStep3 = await page.getByTestId('create-group-step-3').isVisible().catch(() => false);
    expect(onStep4 || onStep3).toBe(true);
    expect(onStep4 && !onStep3 ? false : true).toBe(true);
  });
});
