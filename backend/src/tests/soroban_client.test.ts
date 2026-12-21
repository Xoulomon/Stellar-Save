jest.mock('../config', () => ({
  config: {
    soroban: {
      timeoutMs: 100,
      retryAttempts: 3,
    },
  },
}));

jest.mock('../logger', () => ({
  logger: {
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('../lib/soroban', () => ({
  getSorobanPool: jest.fn(),
}));

import { getSorobanPool } from '../lib/soroban';
import { SorobanClient } from '../lib/soroban_rpc_client';

describe('SorobanClient', () => {
  const getPool = getSorobanPool as jest.Mock;
  let withClient: jest.Mock;
  let randomSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    withClient = jest.fn();
    getPool.mockReturnValue({ withClient });
  });

  afterEach(() => {
    randomSpy.mockRestore();
    jest.useRealTimers();
  });

  it('retries transient RPC failures with exponential backoff', async () => {
    withClient
      .mockRejectedValueOnce(new Error('RPC call timed out'))
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValue({ sequence: 42 });

    const client = new SorobanClient({ timeoutMs: 100, retryAttempts: 3 });
    const resultPromise = client.getLatestLedger();

    await jest.runAllTimersAsync();

    await expect(resultPromise).resolves.toEqual({ sequence: 42 });
    expect(withClient).toHaveBeenCalledTimes(3);
  });

  it('rejects a timed-out RPC call without retrying when retries are disabled', async () => {
    withClient.mockImplementation(() => new Promise(() => undefined));

    const client = new SorobanClient({ timeoutMs: 50, retryAttempts: 1 });
    const resultPromise = client.getLatestLedger();
    const rejection = expect(resultPromise).rejects.toThrow(
      'RPC call timed out after 50ms'
    );

    await jest.advanceTimersByTimeAsync(50);

    await rejection;
    expect(withClient).toHaveBeenCalledTimes(1);
  });
});
