/**
 * Soroban RPC client wrapper.
 *
 * SDK calls pass through the shared pool, circuit breaker, timeout and retry
 * policy so callers do not need to reproduce network failure handling.
 */

import { withRetry } from '@stellar-save/shared-utils';

import { config } from '../config';
import { logger } from '../logger';
import { rpcRetryPolicy } from './retry_policies';
import { getSorobanPool } from './soroban';

import type { rpc as SorobanRpc } from '@stellar/stellar-sdk';

export interface SorobanClientConfig {
  timeoutMs?: number;
  retryAttempts?: number;
}

export class SorobanClient {
  private readonly config: Required<SorobanClientConfig>;

  constructor(clientConfig: SorobanClientConfig = {}) {
    this.config = {
      timeoutMs: clientConfig.timeoutMs ?? config.soroban.timeoutMs,
      retryAttempts: clientConfig.retryAttempts ?? config.soroban.retryAttempts,
    };
  }

  async getTransaction(txHash: string): Promise<SorobanRpc.GetTransactionResponse | null> {
    return this.withRetry(() =>
      getSorobanPool().withClient((client) => client.getTransaction(txHash), 'getTransaction')
    );
  }

  async simulateTransaction(transaction: string): Promise<SorobanRpc.SimulateTransactionResponse> {
    return this.withRetry(() =>
      getSorobanPool().withClient(
        (client) => client.simulateTransaction(transaction),
        'simulateTransaction'
      )
    );
  }

  async sendTransaction(transaction: string): Promise<SorobanRpc.SendTransactionResponse> {
    return this.withRetry(() =>
      getSorobanPool().withClient(
        (client) => client.sendTransaction(transaction),
        'sendTransaction'
      )
    );
  }

  async getLatestLedger(): Promise<SorobanRpc.GetLatestLedgerResponse> {
    return this.withRetry(() =>
      getSorobanPool().withClient((client) => client.getLatestLedger(), 'getLatestLedger')
    );
  }

  async getNetwork(): Promise<SorobanRpc.GetNetworkResponse> {
    return this.withRetry(() =>
      getSorobanPool().withClient((client) => client.getNetwork(), 'getNetwork')
    );
  }

  async getHealth(): Promise<SorobanRpc.GetHealthResponse> {
    return this.withRetry(() =>
      getSorobanPool().withClient((client) => client.getHealth(), 'getHealth')
    );
  }

  async getEvents(options: SorobanRpc.GetEventsRequest): Promise<SorobanRpc.GetEventsResponse> {
    return this.withRetry(() =>
      getSorobanPool().withClient((client) => client.getEvents(options), 'getEvents')
    );
  }

  async getLedgerEntries(...keys: string[]): Promise<SorobanRpc.GetLedgerEntriesResponse> {
    return this.withRetry(() =>
      getSorobanPool().withClient((client) => client.getLedgerEntries(...keys), 'getLedgerEntries')
    );
  }

  async requestCostEstimate(transaction: string): Promise<SorobanRpc.CostEstimate> {
    return this.withRetry(async () => {
      const response = await getSorobanPool().withClient(
        (client) => client.simulateTransaction(transaction),
        'requestCostEstimate'
      );
      if (!('cost' in response)) {
        throw new Error('Failed to get cost estimate from simulation response');
      }
      return response.cost;
    });
  }

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    return withRetry(
      async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const timeoutPromise = new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`RPC call timed out after ${this.config.timeoutMs}ms`)),
              this.config.timeoutMs
            );
          });
          return await Promise.race([fn(), timeoutPromise]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      },
      {
        ...rpcRetryPolicy,
        attempts: this.config.retryAttempts,
        onRetry: ({ attempt, error }) => {
          logger.warn(
            `Soroban RPC call failed, retrying (attempt ${attempt + 1}/${this.config.retryAttempts})`,
            {
              error: error instanceof Error ? error.message : String(error),
            }
          );
        },
      }
    ).catch((error: unknown) => {
      logger.error('Soroban RPC call failed after retries', {
        error: error instanceof Error ? error.message : String(error),
        attempts: this.config.retryAttempts,
      });
      throw error;
    });
  }
}

let client: SorobanClient | null = null;

export function getSorobanClient(clientConfig?: SorobanClientConfig): SorobanClient {
  if (!client) {
    client = new SorobanClient(clientConfig);
  }
  return client;
}

export function resetSorobanClient(): void {
  client = null;
}
