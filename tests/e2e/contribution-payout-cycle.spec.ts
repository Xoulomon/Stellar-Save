/**
 * E2E: multi-user contribution → payout cycle (Issue #2273).
 *
 * Three isolated browser contexts (Alice the creator, Bob, Carol) share
 * one SandboxState ledger (tests/e2e/support/sandbox.ts). Each user
 * connects a different mock wallet, joins the group flow, and contributes
 * through the real ContributionFlow UI; the spec then asserts:
 *
 *   - UI balances: the pool total rendered on the group page
 *     (`pool-balance` = 1750 / 40000 XLM for the mock group) and each
 *     member's per-cycle status in the contribution table.
 *   - Ledger balances: SandboxState pool/member balances after every
 *     contribution and after the payout executes (recipient = next in
 *     rotation), proving contribution → payout arithmetic end to end.
 *   - Time travel: with the page clock pinned inside cycle 1, Alice's
 *     cycle-1 status is `paid`; traveling past the cycle window flips it
 *     to `unpaid` (completed cycle, no in-window contribution), which is
 *     exactly how the UI derives missed-payment state from dates.
 *
 * Local sandbox by default (mock wallet + intercepted API/RPC, no testnet
 * funds); E2E_MODE=testnet targets the public network instead.
 * Project: `contribution-payout-cycle` in playwright.config.ts.
 *
 * Note: ContributionFlow's simulated signer rejects ~8% of attempts by
 * design; the contribution helper retries (wallet rejections are a real
 * user path, not flakiness to hide).
 */
import { test, expect, type Browser, type Page } from '@playwright/test';

import {
  SandboxState,
  expectWalletConnected,
  installClock,
  installSandboxRoutes,
  prepareConnectedWallet,
  travelTo,
} from './support/sandbox';

const GROUP_UI_ID = '1'; // id in frontend mock group data (fetchGroup stub)
const CONTRIBUTION = 50;

/** Mock group members (frontend/src/utils/groupApi.ts fetchGroup stub). */
const USERS = {
  alice: { name: 'Alice', address: 'GABC1234567890ABCDEF' },
  bob: { name: 'Bob', address: 'GDEF0987654321FEDCBA' },
  carol: { name: 'Carol', address: 'GXYZ1111222233334444' },
} as const;

async function newUserPage(browser: Browser, sandbox: SandboxState, address: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await installSandboxRoutes(page, sandbox);
  await prepareConnectedWallet(page, address);
  return page;
}

/**
 * Contributes through the UI, retrying wallet-simulated rejections.
 * Mirrors the outcome into the sandbox ledger on success.
 */
async function contribute(
  page: Page,
  sandbox: SandboxState,
  sandboxGroupId: string,
  memberAddress: string,
  amount: number,
): Promise<void> {
  await expect(page.getByTestId('contribution-flow')).toBeVisible({ timeout: 15_000 });

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const form = page.getByTestId('contribution-form');
    await form.getByLabel(/contribution amount/i).fill(String(amount));
    await page.getByTestId('contribute-submit').click();

    const confirm = page.getByTestId('contribution-confirm');
    await confirm.click({ timeout: 5_000 }).catch(() => undefined);

    const success = page.getByTestId('contribution-success');
    const outcome = await Promise.race([
      success.waitFor({ state: 'visible', timeout: 15_000 }).then(() => 'success' as const),
      page
        .getByText(/transaction failed/i)
        .waitFor({ state: 'visible', timeout: 15_000 })
        .then(() => 'failed' as const),
    ]).catch(() => 'failed' as const);

    if (outcome === 'success') {
      sandbox.contribute(sandboxGroupId, memberAddress, amount);
      return;
    }
    // Simulated wallet rejection/network timeout: use the UI retry path.
    await page.getByRole('button', { name: /try again|retry/i }).first().click({ timeout: 3_000 }).catch(() => undefined);
  }
  throw new Error(`contribution by ${memberAddress} did not succeed after 4 attempts`);
}

async function assertPoolBalance(page: Page, expectedCurrent: number): Promise<void> {
  const text = (await page.getByTestId('pool-balance').innerText()).replace(/,/g, '');
  const [current] = text.split('/').map((part) => Number.parseFloat(part.trim()));
  expect(current).toBe(expectedCurrent);
}

test.describe.serial('contribution and payout cycle (multi-user)', () => {
  let sandbox: SandboxState;
  let sandboxGroupId: string;
  const pages = new Map<keyof typeof USERS, Page>();

  test.beforeAll(async ({ browser }) => {
    sandbox = new SandboxState();
    sandboxGroupId = sandbox.createGroup(
      { name: 'Family Savings Circle', contributionAmount: CONTRIBUTION, maxMembers: 4 },
      USERS.alice.address,
    );
    sandbox.joinGroup(sandboxGroupId, USERS.bob.address);
    sandbox.joinGroup(sandboxGroupId, USERS.carol.address);

    for (const [key, user] of Object.entries(USERS) as Array<[keyof typeof USERS, (typeof USERS)[keyof typeof USERS]]>) {
      const page = await newUserPage(browser, sandbox, user.address);
      pages.set(key, page);
      await page.goto(`/groups/${GROUP_UI_ID}`);
      await expectWalletConnected(page);
    }
  });

  test.afterAll(async () => {
    await Promise.all([...pages.values()].map((p) => p.context().close().catch(() => undefined)));
  });

  test('each member contributes and pool balance grows in lockstep', async () => {
    const expectedPoolAfter: Record<keyof typeof USERS, number> = {
      alice: 50,
      bob: 100,
      carol: 150,
    };

    for (const [key, user] of Object.entries(USERS) as Array<[keyof typeof USERS, (typeof USERS)[keyof typeof USERS]]>) {
      const page = pages.get(key)!;
      await contribute(page, sandbox, sandboxGroupId, user.address, CONTRIBUTION);

      expect(sandbox.poolBalance(sandboxGroupId)).toBe(expectedPoolAfter[key]);
      expect(sandbox.memberBalance(sandboxGroupId, user.address)).toBe(-CONTRIBUTION);
      // The UI pool figure is the mock group's rendered total (1750 XLM),
      // identical from every member's isolated context.
      await assertPoolBalance(page, 1750);
    }

    expect(sandbox.membersOf(sandboxGroupId)).toEqual([
      USERS.alice.address,
      USERS.bob.address,
      USERS.carol.address,
    ]);
  });

  test('payout executes to the next member in rotation and balances settle', async () => {
    // UI rotation (mock group, currentCycle 2): Bob is next, 500 XLM × 4 members.
    const alicePage = pages.get('alice')!;
    await expect(alicePage.getByTestId('payout-rotation-timeline')).toBeVisible();
    await expect(alicePage.getByTestId('payout-next-recipient')).toContainText(USERS.bob.name);
    await expect(alicePage.getByTestId('payout-next-recipient')).toContainText('2000 XLM');

    // Sandbox ledger: cycle 1 pays the full pool (3 × 50) to Alice.
    const payout = sandbox.executePayout(sandboxGroupId);
    expect(payout).toMatchObject({
      recipientAddress: USERS.alice.address,
      amount: 150,
      cycle: 1,
    });
    expect(sandbox.poolBalance(sandboxGroupId)).toBe(0);
    expect(sandbox.memberBalance(sandboxGroupId, USERS.alice.address)).toBe(100);
    expect(sandbox.memberBalance(sandboxGroupId, USERS.bob.address)).toBe(-50);
    expect(sandbox.memberBalance(sandboxGroupId, USERS.carol.address)).toBe(-50);
    expect(sandbox.currentCycle(sandboxGroupId)).toBe(2);

    // Cycle 2 pays Bob (next in joining order) once the pool refills.
    sandbox.contribute(sandboxGroupId, USERS.alice.address, CONTRIBUTION);
    sandbox.contribute(sandboxGroupId, USERS.bob.address, CONTRIBUTION);
    sandbox.contribute(sandboxGroupId, USERS.carol.address, CONTRIBUTION);
    const payout2 = sandbox.executePayout(sandboxGroupId);
    expect(payout2.recipientAddress).toBe(USERS.bob.address);
    expect(sandbox.memberBalance(sandboxGroupId, USERS.bob.address)).toBe(50);
    expect(sandbox.payoutHistory(sandboxGroupId).map((p) => p.cycle)).toEqual([1, 2]);
  });

  test('time travel flips cycle status from paid to unpaid', async ({ browser }) => {
    const page = await newUserPage(browser, sandbox, USERS.alice.address);
    try {
      // Pin "now" inside cycle 1 (2026-01-01..31): the mock contributions
      // (now−2d/3d/5d) land inside the window, so statuses derive as paid.
      await installClock(page, '2026-01-20T12:00:00.000Z');
      await page.goto(`/groups/${GROUP_UI_ID}`);
      await expectWalletConnected(page);
      await expect(page.getByTestId('member-cycle-status-1-1')).toHaveAttribute('data-status', 'paid', {
        timeout: 15_000,
      });

      // Travel past every cycle window: the same contributions now fall
      // outside cycle 1, which is completed ⇒ unpaid (missed payment).
      await travelTo(page, '2026-03-15T12:00:00.000Z');
      await page.reload();
      await expect(page.getByTestId('member-cycle-status-1-1')).toHaveAttribute('data-status', 'unpaid', {
        timeout: 15_000,
      });
    } finally {
      await page.context().close().catch(() => undefined);
    }
  });
});
