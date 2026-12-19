/**
 * Mock Soroban RPC server for backend and frontend tests.
 *
 * Issue #2277 — provides recorded responses, simulated failures, and latency
 * injection so integration tests never depend on a live Soroban endpoint.
 *
 * Usage — backend (Jest):
 *   import { createSorobanRpcMock } from '../../tests/mocks/soroban-rpc';
 *
 *   const mock = createSorobanRpcMock();
 *   // override a single response:
 *   mock.getLatestLedger.mockResolvedValueOnce({ sequence: 999 });
 *
 * Usage — simulate a network outage:
 *   const mock = createSorobanRpcMock({ mode: 'offline' });
 *
 * Usage — simulate degraded latency:
 *   const mock = createSorobanRpcMock({ latencyMs: 200 });
 */

// ── Types ─────────────────────────────────────────────────────────────────────

export type MockMode = 'online' | 'offline' | 'flaky';

export interface SorobanRpcMockOptions {
  /**
   * Behaviour preset:
   * - `online`  — all calls succeed with recorded responses (default).
   * - `offline` — all calls reject with ECONNREFUSED.
   * - `flaky`   — the first call rejects, subsequent calls succeed.
   */
  mode?: MockMode;
  /** Artificial latency added to every response (ms). Defaults to 0. */
  latencyMs?: number;
  /** Seed the recorded ledger sequence. Defaults to 1234. */
  initialLedger?: number;
}

export interface SimulatedTransactionResult {
  error?: string;
  result?: {
    retval: { switch: () => { name: string } };
  };
  minResourceFee?: string;
  footprint?: null;
}

export interface SentTransactionResult {
  status: 'PENDING' | 'ERROR';
  hash: string;
  errorResult?: string | null;
}

export interface GetTransactionResult {
  status: 'SUCCESS' | 'FAILED' | 'NOT_FOUND';
  returnValue?: null;
  ledger?: number;
}

export interface AccountRecord {
  accountId: () => string;
  sequenceNumber: () => string;
  incrementSequenceNumber: () => void;
}

export interface LedgerRecord {
  sequence: number;
}

export interface EventsResult {
  events: unknown[];
}

/** Full mock surface that mirrors `rpc.Server` from @stellar/stellar-sdk. */
export interface SorobanRpcMock {
  getAccount: jest.Mock<Promise<AccountRecord>>;
  simulateTransaction: jest.Mock<Promise<SimulatedTransactionResult>>;
  sendTransaction: jest.Mock<Promise<SentTransactionResult>>;
  getTransaction: jest.Mock<Promise<GetTransactionResult>>;
  getLatestLedger: jest.Mock<Promise<LedgerRecord>>;
  getEvents: jest.Mock<Promise<EventsResult>>;
}

// ── Recorded responses ────────────────────────────────────────────────────────

const FAKE_ACCOUNT_ID = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN';
const FAKE_TX_HASH = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';

function recordedAccount(): AccountRecord {
  return {
    accountId: () => FAKE_ACCOUNT_ID,
    sequenceNumber: () => '0',
    incrementSequenceNumber: () => {},
  };
}

function recordedSimulate(): SimulatedTransactionResult {
  return {
    error: undefined,
    result: {
      retval: { switch: () => ({ name: 'scvVoid' }) },
    },
    minResourceFee: '100',
    footprint: null,
  };
}

function recordedSend(): SentTransactionResult {
  return {
    status: 'PENDING',
    hash: FAKE_TX_HASH,
    errorResult: null,
  };
}

function recordedGetTransaction(ledger: number): GetTransactionResult {
  return {
    status: 'SUCCESS',
    returnValue: null,
    ledger,
  };
}

function recordedGetLatestLedger(sequence: number): LedgerRecord {
  return { sequence };
}

function recordedGetEvents(): EventsResult {
  return { events: [] };
}

// ── Error factories ───────────────────────────────────────────────────────────

function networkError(method: string): Error {
  return Object.assign(new Error(`ECONNREFUSED — simulated Soroban RPC offline (${method})`), {
    code: 'ECONNREFUSED',
  });
}

// ── Latency wrapper ───────────────────────────────────────────────────────────

function withLatency<T>(value: T, ms: number): Promise<T> {
  if (ms <= 0) return Promise.resolve(value);
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

// ── Factory ───────────────────────────────────────────────────────────────────

/**
 * Create a fully configured mock of `rpc.Server` for use in backend and
 * frontend unit/integration tests.
 *
 * The returned object is a plain record of `jest.Mock` functions so individual
 * tests can override specific calls without touching unrelated paths.
 */
export function createSorobanRpcMock(options: SorobanRpcMockOptions = {}): SorobanRpcMock {
  const { mode = 'online', latencyMs = 0, initialLedger = 1234 } = options;

  function makeMethod<T>(
    successValue: () => T,
    methodName: string,
    isFlaky = false,
  ): jest.Mock<Promise<T>> {
    switch (mode) {
      case 'offline':
        return jest.fn().mockRejectedValue(networkError(methodName));

      case 'flaky':
        return jest.fn()
          .mockRejectedValueOnce(networkError(methodName))
          .mockImplementation(() => withLatency(successValue(), latencyMs));

      default:
        if (isFlaky) {
          return jest.fn()
            .mockRejectedValueOnce(networkError(methodName))
            .mockImplementation(() => withLatency(successValue(), latencyMs));
        }
        return jest.fn().mockImplementation(() => withLatency(successValue(), latencyMs));
    }
  }

  return {
    getAccount: makeMethod(() => recordedAccount(), 'getAccount'),
    simulateTransaction: makeMethod(() => recordedSimulate(), 'simulateTransaction'),
    sendTransaction: makeMethod(() => recordedSend(), 'sendTransaction'),
    getTransaction: makeMethod(() => recordedGetTransaction(initialLedger), 'getTransaction'),
    getLatestLedger: makeMethod(() => recordedGetLatestLedger(initialLedger), 'getLatestLedger'),
    getEvents: makeMethod(() => recordedGetEvents(), 'getEvents'),
  };
}

/**
 * Returns a mock configured to fail on first call and succeed subsequently.
 * Convenience wrapper for the most common flaky-RPC scenario.
 */
export function createFlakySorobanRpcMock(options: Omit<SorobanRpcMockOptions, 'mode'> = {}): SorobanRpcMock {
  return createSorobanRpcMock({ ...options, mode: 'flaky' });
}

/**
 * Returns a mock where all methods always reject — simulates a full outage.
 * Useful for circuit-breaker trip tests.
 */
export function createOfflineSorobanRpcMock(): SorobanRpcMock {
  return createSorobanRpcMock({ mode: 'offline' });
}

/**
 * Returns a mock with artificial latency. Useful for timeout and pool-starvation tests.
 */
export function createSlowSorobanRpcMock(latencyMs: number): SorobanRpcMock {
  return createSorobanRpcMock({ mode: 'online', latencyMs });
}

// ── Horizon mock (companion) ──────────────────────────────────────────────────

export interface HorizonRpcMockOptions {
  mode?: MockMode;
  latencyMs?: number;
}

export interface HorizonRpcMock {
  loadAccount: jest.Mock;
  submitTransaction: jest.Mock;
  ledgers: jest.Mock;
  transactions: jest.Mock;
  payments: jest.Mock;
}

/**
 * Create a mock of `Horizon.Server` that can be used anywhere the indexer or
 * other backend services call the Horizon HTTP API.
 */
export function createHorizonRpcMock(options: HorizonRpcMockOptions = {}): HorizonRpcMock {
  const { mode = 'online', latencyMs = 0 } = options;
  const fake = FAKE_ACCOUNT_ID;

  const networkErr = networkError('horizon');

  function horizonMethod<T>(successValue: T): jest.Mock {
    if (mode === 'offline') return jest.fn().mockRejectedValue(networkErr);
    if (mode === 'flaky') {
      return jest.fn()
        .mockRejectedValueOnce(networkErr)
        .mockImplementation(() => withLatency(successValue, latencyMs));
    }
    return jest.fn().mockImplementation(() => withLatency(successValue, latencyMs));
  }

  const ledgerRecord = { sequence: 1234, closed_at: '2024-01-01T00:00:00Z' };

  return {
    loadAccount: horizonMethod({
      id: fake,
      balances: [{ asset_type: 'native', balance: '100.0000000' }],
      sequence: '0',
    }),
    submitTransaction: horizonMethod({
      hash: FAKE_TX_HASH,
      successful: true,
    }),
    ledgers: jest.fn().mockReturnValue({
      order: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      call: jest
        .fn()
        .mockImplementation(() => withLatency({ records: [ledgerRecord] }, latencyMs)),
    }),
    transactions: jest.fn().mockReturnValue({
      forAccount: jest.fn().mockReturnThis(),
      cursor: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      stream: jest.fn().mockReturnValue(() => {}),
      call: jest.fn().mockImplementation(() => withLatency({ records: [] }, latencyMs)),
    }),
    payments: jest.fn().mockReturnValue({
      forAccount: jest.fn().mockReturnThis(),
      call: jest.fn().mockImplementation(() => withLatency({ records: [] }, latencyMs)),
    }),
  };
}
