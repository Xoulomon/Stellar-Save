import { withRetry } from '@stellar-save/shared-utils';

import { PrismaClient } from '../generated/prisma/client';
import { runInTransaction } from '../lib/transaction';
import { horizonRetryPolicy } from '../lib/retry_policies';
import { logger as defaultLogger } from '../logger';

export interface IndexerLogger {
  info(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface IndexerOptions {
  /** How long to wait between polls when no new transactions are found (ms). Default: 5000 */
  pollIntervalMs?: number;
  /** Page size for each Horizon request. Default: 200 */
  pageSize?: number;
  /** Injected Prisma client (for testability / DI). */
  prisma?: PrismaClient;
  /** Injected logger (for testability / DI). */
  logger?: IndexerLogger;
  /** Injected fetch implementation (for testability). */
  fetchFn?: typeof fetch;
}

export interface TransactionPage {
  transactions: {
    id: string;
    txHash: string;
    ledgerSeq: number;
    sourceAccount: string;
    feePaid: number;
    operationCount: number;
    envelopeXdr: string | null;
    resultXdr: string | null;
    pagingToken: string;
    createdAt: Date;
    indexedAt: Date;
  }[];
  total: number;
  limit: number;
  offset: number;
}

export interface HorizonTx {
  hash: string;
  ledger: string | number;
  source_account?: string;
  fee_charged?: string;
  operation_count?: number;
  envelope_xdr?: string | null;
  result_xdr?: string | null;
  paging_token: string;
  created_at?: string;
}

export class HorizonIndexer {
  private prisma: PrismaClient;
  private logger: IndexerLogger;
  private fetchFn: typeof fetch;
  private horizonUrl: string;
  private contractId: string;
  private pollIntervalMs: number;
  private pageSize: number;
  private isRunning = false;

  constructor(horizonUrl: string, contractId: string, options: IndexerOptions = {}) {
    this.horizonUrl = horizonUrl.replace(/\/$/, '');
    this.contractId = contractId;
    this.pollIntervalMs = options.pollIntervalMs ?? 5000;
    this.pageSize = options.pageSize ?? 200;
    this.prisma =
      options.prisma ?? new (PrismaClient as unknown as new () => PrismaClient)();
    this.logger = options.logger ?? defaultLogger;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async start(): Promise<void> {
    if (this.isRunning) {
      this.logger.info('[HorizonIndexer] Already running');
      return;
    }
    this.isRunning = true;
    this.logger.info('[HorizonIndexer] Starting — contract:', this.contractId);
    // Run poll loop detached so callers are not blocked
    this.runPollLoop().catch((err) => {
      this.logger.error('[HorizonIndexer] Fatal error in poll loop:', err);
      this.isRunning = false;
    });
  }

  async stop(): Promise<void> {
    this.isRunning = false;
    await this.prisma.$disconnect();
    this.logger.info('[HorizonIndexer] Stopped');
  }

  /** Returns the highest ledger sequence seen in the indexed transactions table. */
  async getLastIndexedLedger(): Promise<number> {
    const row = await this.prisma.indexedTransaction.findFirst({
      orderBy: { ledgerSeq: 'desc' },
      select: { ledgerSeq: true },
    });
    return row?.ledgerSeq ?? 0;
  }

  /** Query stored transactions with optional filters. */
  async getTransactions(
    options: {
      limit?: number;
      offset?: number;
      sourceAccount?: string;
      minLedger?: number;
      maxLedger?: number;
    } = {}
  ): Promise<TransactionPage> {
    const where: Record<string, unknown> = {};

    if (options.sourceAccount) where.sourceAccount = options.sourceAccount;
    if (options.minLedger !== undefined || options.maxLedger !== undefined) {
      const ledgerFilter: Record<string, number> = {};
      if (options.minLedger !== undefined) ledgerFilter.gte = options.minLedger;
      if (options.maxLedger !== undefined) ledgerFilter.lte = options.maxLedger;
      where.ledgerSeq = ledgerFilter;
    }

    const limit = options.limit ?? 50;
    const offset = options.offset ?? 0;

    const [transactions, total] = await Promise.all([
      this.prisma.indexedTransaction.findMany({
        where,
        orderBy: { ledgerSeq: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.indexedTransaction.count({ where }),
    ]);

    return { transactions, total, limit, offset };
  }

  // ── Private helpers ──────────────────────────────────────────────────────────

  private async runPollLoop(): Promise<void> {
    let cursor = await this.resumeCursor();

    while (this.isRunning) {
      try {
        const url = new URL(
          `/accounts/${encodeURIComponent(this.contractId)}/transactions`,
          this.horizonUrl
        );
        url.searchParams.set('cursor', cursor);
        url.searchParams.set('order', 'asc');
        url.searchParams.set('limit', String(this.pageSize));

        const res = await withRetry(async () => {
          const r = await this.fetchFn(url.toString());
          if (!r.ok) throw new Error(`Horizon responded ${r.status} for ${url}`);
          return r;
        }, horizonRetryPolicy);

        const body = (await res.json()) as { _embedded?: { records?: HorizonTx[] } };
        const records: HorizonTx[] = body._embedded?.records ?? [];

        if (records.length === 0) {
          await this.delay(this.pollIntervalMs);
          continue;
        }

        // Persist the whole page atomically so a mid-page failure rolls back
        // and the cursor is not advanced past unindexed transactions.
        await runInTransaction(this.prisma, async (tx) => {
          for (const record of records) {
            await this.storeTx(record, tx);
          }
        });

        // Advance cursor to the paging_token of the last record processed
        cursor = records[records.length - 1].paging_token;
        this.logger.info(`[HorizonIndexer] Indexed ${records.length} tx(s), cursor now ${cursor}`);
      } catch (err) {
        this.logger.error('[HorizonIndexer] Poll error:', err);
        await this.delay(this.pollIntervalMs * 2);
      }
    }
  }

  /** Pick up where we left off: use the paging_token of the last stored tx, or 'now'. */
  private async resumeCursor(): Promise<string> {
    const latest = await this.prisma.indexedTransaction.findFirst({
      orderBy: { ledgerSeq: 'desc' },
      select: { pagingToken: true, ledgerSeq: true },
    });

    if (latest) {
      this.logger.info(`[HorizonIndexer] Resuming from ledger ${latest.ledgerSeq}`);
      return latest.pagingToken;
    }

    // No prior state — start from the current tip of the chain
    this.logger.info('[HorizonIndexer] No prior state; starting from current ledger tip');
    return 'now';
  }

  /**
   * Upsert one transaction; the unique constraint on txHash provides deduplication.
   * Runs on the supplied transaction client so the caller controls atomicity.
   */
  private async storeTx(
    tx: HorizonTx,
    client: Pick<PrismaClient, 'indexedTransaction'> = this.prisma
  ): Promise<void> {
    try {
      await client.indexedTransaction.upsert({
        where: { txHash: tx.hash },
        // On conflict: do nothing — duplicate is already stored
        update: {},
        create: {
          txHash: tx.hash,
          ledgerSeq: Number(tx.ledger),
          sourceAccount: tx.source_account ?? '',
          feePaid: tx.fee_charged ? parseInt(tx.fee_charged, 10) : 0,
          operationCount: tx.operation_count ?? 0,
          envelopeXdr: tx.envelope_xdr ?? null,
          resultXdr: tx.result_xdr ?? null,
          pagingToken: tx.paging_token,
          createdAt: tx.created_at ? new Date(tx.created_at) : new Date(),
        },
      });
    } catch (err: unknown) {
      // Unique-constraint violations from concurrent indexers are harmless
      if (!String(err).includes('Unique constraint')) {
        this.logger.error('[HorizonIndexer] Failed to store tx', tx.hash, err);
      }
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
