/**
 * Local-sandbox support for the root Playwright suites (Issues #2272/#2273).
 *
 * "Sandbox" means: no testnet funds, no shared backend, no browser
 * extension. Three pieces make that possible:
 *
 *  1. `injectMockWallet` / `seedWalletSession` — install an auto-approving
 *     Freighter-shaped API on `window.freighter` / `window.freighterApi`
 *     (so wallet modules see an installed extension) and persist a wallet
 *     session the same way `WalletConnectionProvider` does after a real
 *     connect. Together they put the app in the `connected` state without
 *     a browser extension or testnet funds.
 *
 *  2. `SandboxState` — an in-Node model of groups, contributions, pool
 *     balances and the payout rotation. API-shaped helpers read/write it;
 *     specs assert balances against it. (The frontend's group data layer
 *     is still stubbed behind VITE_USE_MOCKS — TODO #2306 — so UI balance
 *     assertions use the rendered mock pool while this state machine
 *     proves the contribution → payout arithmetic the UI will surface.)
 *
 *  3. `installSandboxRoutes` — Playwright route interception that answers
 *     `**\/api/**` and Soroban RPC calls from SandboxState, so nothing in
 *     a run touches testnet. Set E2E_MODE=testnet to skip interception and
 *     target a real (Passphrase/Test SDF) network instead.
 *
 * Time travel is provided by Playwright's clock API (`installClock` /
 * `advanceClock`), which shifts the page's Date/timers without waiting.
 */
import type { Page, Route } from '@playwright/test';

/** Well-known funded keys on the Stellar standalone network. */
export const SANDBOX_ACCOUNTS = {
  creator: {
    publicKey: 'GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPGOZ3ZZBY4RNGRUK6YHPZDZES',
    secretKey: 'SC5O7VZUXDJ57JMKA46MRZM19YGKBKUPTZKI7BKBVSASAMHCHC4MAQM',
  },
  member1: {
    publicKey: 'GAIH3ULLFQ4DGSECF2AR555KZ4KNDGEKN4AFI4SU2M7B43MGK3QJZNSR',
    secretKey: 'SCZANGBA5RLCQ57XMFFQ5YWKXHXEQKUHNKKZEQ5XKXYODEDLC4WD44P',
  },
  member2: {
    publicKey: 'G6D5R5MRVV4LU7ZFSQH4E6U3NQGHYJX2KMA4Z5QW3X7Y6T5S4R3Q2P1O',
    secretKey: 'SB3P2O1N6M5L4K3J2H1G0F9E8D7C6B5A4Z3Y2X1W9V8U7T6S5R4Q3P2O1',
  },
} as const;

export type SandboxAccountName = keyof typeof SANDBOX_ACCOUNTS;

/**
 * Address of member "Alice" in the frontend mock group data
 * (frontend/src/mocks + fetchGroup stub). Group-detail membership checks
 * compare the connected address against these mock member addresses, so
 * contribution specs connect as Alice.
 */
export const MOCK_GROUP_MEMBER_ADDRESS = 'GABC1234567890ABCDEF';

export const E2E_MODE = process.env.E2E_MODE === 'testnet' ? 'testnet' : 'local-sandbox';

/** Installs an auto-approving mock Freighter wallet for one sandbox account. */
export async function injectMockWallet(
  page: Page,
  account: SandboxAccountName | { publicKey: string },
): Promise<string> {
  const publicKey = typeof account === 'string' ? SANDBOX_ACCOUNTS[account].publicKey : account.publicKey;
  await page.addInitScript((pk: string) => {
    const freighter = {
      isConnected: () => Promise.resolve(true),
      isAllowed: () => Promise.resolve(true),
      getAddress: () => Promise.resolve(pk),
      getPublicKey: () => Promise.resolve(pk),
      getNetwork: () => Promise.resolve('STANDALONE'),
      getNetworkDetails: () =>
        Promise.resolve({
          network: 'STANDALONE',
          networkPassphrase: 'Standalone Network ; February 2017',
          networkUrl: 'http://localhost:8000',
          sorobanRpcUrl: 'http://localhost:8000/soroban/rpc',
        }),
      signTransaction: (xdr: string) => Promise.resolve(xdr),
      signAuthEntry: (entry: string) => Promise.resolve(entry),
    };
    const w = window as unknown as Record<string, unknown>;
    w['freighter'] = freighter;
    w['freighterApi'] = freighter;
  }, publicKey);
  return publicKey;
}

/**
 * Persists a wallet session exactly the way `WalletConnectionProvider`
 * does on a successful connect (`localStorage.setItem('swk_address', …)` +
 * `swk_wallet`). On next load the provider restores `status: 'connected'`
 * (frontend/src/wallet/WalletConnectionProvider.tsx:85-93).
 *
 * The product's clickable connect button (WalletIntegration, used by
 * Header) is not mounted in the app tree yet, so E2E establishes the
 * session through the same storage contract the button writes — a seeded
 * session is indistinguishable from a clicked one for every consumer.
 * Call before `page.goto` (init scripts only apply to subsequent loads).
 */
export async function seedWalletSession(page: Page, address: string): Promise<void> {
  await page.addInitScript((addr: string) => {
    window.localStorage.setItem('swk_address', addr);
    window.localStorage.setItem('swk_wallet', 'freighter');
  }, address);
}

/**
 * Prepares a page for a connected-wallet run: installs the mock Freighter
 * API (so wallet modules see an installed extension) and seeds the
 * persisted session for `address`.
 */
export async function prepareConnectedWallet(page: Page, address: string): Promise<void> {
  await injectMockWallet(page, { publicKey: address });
  await seedWalletSession(page, address);
}

/** Waits for the stable connected-state indicator (AppLayout pages). */
export async function expectWalletConnected(page: Page): Promise<void> {
  await page
    .getByTestId('wallet-status-connected')
    .first()
    .waitFor({ state: 'visible', timeout: 10_000 });
}

export interface SandboxGroupInput {
  name: string;
  contributionAmount: number;
  maxMembers: number;
  cycleDurationSeconds?: number;
}

export interface SandboxContribution {
  groupId: string;
  memberAddress: string;
  amount: number;
  cycle: number;
}

export interface SandboxPayout {
  groupId: string;
  recipientAddress: string;
  amount: number;
  cycle: number;
}

/**
 * In-memory ROSCA ledger for the sandbox. Balances are derived from the
 * contribution/payout journals (never stored twice), so assertions cannot
 * drift from the recorded events.
 */
export class SandboxState {
  private groups = new Map<string, Required<SandboxGroupInput> & { members: string[] }>();
  private contributions: SandboxContribution[] = [];
  private payouts: SandboxPayout[] = [];
  private sequence = 0;

  createGroup(input: SandboxGroupInput, creatorAddress: string): string {
    this.sequence += 1;
    const groupId = `sandbox-group-${this.sequence}`;
    this.groups.set(groupId, {
      cycleDurationSeconds: 604_800,
      ...input,
      members: [creatorAddress],
    });
    return groupId;
  }

  joinGroup(groupId: string, memberAddress: string): void {
    const group = this.requireGroup(groupId);
    if (!group.members.includes(memberAddress)) {
      if (group.members.length >= group.maxMembers) {
        throw new Error(`group ${groupId} is full (max ${group.maxMembers})`);
      }
      group.members.push(memberAddress);
    }
  }

  membersOf(groupId: string): string[] {
    return [...this.requireGroup(groupId).members];
  }

  contribute(groupId: string, memberAddress: string, amount: number): SandboxContribution {
    const group = this.requireGroup(groupId);
    if (!group.members.includes(memberAddress)) {
      throw new Error(`${memberAddress} is not a member of ${groupId}`);
    }
    if (amount <= 0) {
      throw new Error('contribution amount must be positive');
    }
    const cycle = this.currentCycle(groupId);
    const record: SandboxContribution = { groupId, memberAddress, amount, cycle };
    this.contributions.push(record);
    return record;
  }

  /** Current cycle = payouts already executed + 1. */
  currentCycle(groupId: string): number {
    return this.payouts.filter((p) => p.groupId === groupId).length + 1;
  }

  /** XLM currently pooled for the group (contributions minus payouts). */
  poolBalance(groupId: string): number {
    this.requireGroup(groupId);
    const contributed = this.contributions
      .filter((c) => c.groupId === groupId)
      .reduce((sum, c) => sum + c.amount, 0);
    const paidOut = this.payouts
      .filter((p) => p.groupId === groupId)
      .reduce((sum, p) => sum + p.amount, 0);
    return contributed - paidOut;
  }

  /** Net XLM for one member: payouts received minus contributions made. */
  memberBalance(groupId: string, memberAddress: string): number {
    const made = this.contributions
      .filter((c) => c.groupId === groupId && c.memberAddress === memberAddress)
      .reduce((sum, c) => sum + c.amount, 0);
    const received = this.payouts
      .filter((p) => p.groupId === groupId && p.recipientAddress === memberAddress)
      .reduce((sum, p) => sum + p.amount, 0);
    return received - made;
  }

  /**
   * Executes the payout for the current cycle: the full pool goes to the
   * member at (cycle - 1) in joining order (the classic ROSCA rotation).
   */
  executePayout(groupId: string): SandboxPayout {
    const group = this.requireGroup(groupId);
    const cycle = this.currentCycle(groupId);
    const recipientAddress = group.members[(cycle - 1) % group.members.length];
    const payout: SandboxPayout = {
      groupId,
      recipientAddress,
      amount: this.poolBalance(groupId),
      cycle,
    };
    this.payouts.push(payout);
    return payout;
  }

  payoutHistory(groupId: string): SandboxPayout[] {
    return this.payouts.filter((p) => p.groupId === groupId);
  }

  private requireGroup(groupId: string) {
    const group = this.groups.get(groupId);
    if (!group) throw new Error(`unknown sandbox group ${groupId}`);
    return group;
  }
}

/**
 * Answers backend/RPC traffic from the sandbox so runs never touch a real
 * network. No-op in E2E_MODE=testnet (documented escape hatch).
 */
export async function installSandboxRoutes(page: Page, state: SandboxState): Promise<void> {
  if (E2E_MODE === 'testnet') return;

  await page.route('**/api/**', async (route: Route) => {
    const url = new URL(route.request().url());
    const segments = url.pathname.split('/').filter(Boolean);
    const groupId = segments[segments.length - 1];

    if (route.request().method() === 'GET' && url.pathname.endsWith('/healthz')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'ok', uptimeSeconds: 0, timestamp: new Date().toISOString() }),
      });
      return;
    }

    if (route.request().method() === 'POST' && url.pathname.endsWith('/groups')) {
      const body = route.request().postDataJSON() as Partial<SandboxGroupInput> & { creator?: string };
      const newId = state.createGroup(
        {
          name: body.name ?? 'Sandbox Group',
          contributionAmount: body.contributionAmount ?? 50,
          maxMembers: body.maxMembers ?? 8,
        },
        body.creator ?? SANDBOX_ACCOUNTS.creator.publicKey,
      );
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ id: newId, groupId: newId }),
      });
      return;
    }

    if (route.request().method() === 'GET' && segments.includes('groups')) {
      try {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: groupId,
            members: state.membersOf(groupId),
            poolBalance: state.poolBalance(groupId),
            currentCycle: state.currentCycle(groupId),
          }),
        });
      } catch {
        await route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'unknown sandbox group' }),
        });
      }
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sandbox: true }),
    });
  });

  await page.route('**/soroban/rpc**', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { status: 'healthy' } }),
    });
  });
}

/**
 * Time travel for the page clock (Issue #2273): pins the page's notion of
 * "now" at `isoTime` via Playwright's `setFixedTime`, which mocks Date
 * while leaving real timers running — the app's async flows (mock fetch
 * delays, wallet signing timeouts) therefore still complete, while every
 * `new Date()` the app derives (contribution timestamps, cycle status
 * windows) uses the traveled-to instant. Must be called before `goto`.
 */
export async function installClock(page: Page, isoTime: string): Promise<void> {
  await page.clock.setFixedTime(new Date(isoTime));
}

/** Moves the pinned page clock to an absolute instant (time travel). */
export async function travelTo(page: Page, isoTime: string): Promise<void> {
  await page.clock.setSystemTime(new Date(isoTime));
}
