/**
 * reconciliation_service.ts
 *
 * Automated reconciliation between indexed state and on-chain truth (Issue #3).
 *
 * Strategy
 * ────────
 * 1. A periodic job fetches a sample (or all) groups' on-chain state via the
 *    Soroban RPC `getLedgerEntries` / `simulateTransaction` interface.
 * 2. It compares each group's on-chain fields against what is stored in the
 *    ContractEvent / local DB state.
 * 3. Discrepancies ("drift") are logged, auto-healed where safe (DB update to
 *    match chain truth), and counted.
 * 4. If drift exceeds a configured threshold, a Prometheus alert metric is
 *    set and a structured log entry is emitted at ERROR level for Alertmanager
 *    / PagerDuty to pick up.
 * 5. A Prometheus gauge exposes reconciliation status for dashboards.
 *
 * On-chain read approach
 * ──────────────────────
 * We read the canonical group state by calling the contract's `get_group`
 * view function via `simulateTransaction`.  The exact XDR encoding is handled
 * by `@stellar/stellar-sdk`.  For environments without a real contract we fall
 * back gracefully and log a warning rather than crashing.
 */

import { Contract, xdr, scValToNative } from '@stellar/stellar-sdk';
import { Gauge, Counter } from 'prom-client';

import { config } from './config';
import { GroupStateCache } from './lib/cache';
import { isCircuitOpenError } from './lib/rpc_circuit_breaker';
import { getSorobanPool } from './lib/soroban';
import { logger } from './logger';
import { circuitBreakerFallbacksTotal, cacheStaleReadsTotal } from './metrics';
import { registry } from './metrics';
import { prisma } from './prisma_client';
import { withRetry, type RetryPolicy } from './lib/retry_policies';
import { MS_PER_MINUTE } from './lib/time-units';

// ── Prometheus metrics ─────────────────────────────────────────────────────

export const reconciliationDriftTotal = new Gauge({
  name: 'reconciliation_drift_total',
  help: 'Number of drifted group records found in the last reconciliation run',
  registers: [registry],
});

export const reconciliationHealedTotal = new Counter({
  name: 'reconciliation_healed_total',
  help: 'Total records auto-healed by the reconciliation service',
  registers: [registry],
});

export const reconciliationRunsTotal = new Counter({
  name: 'reconciliation_runs_total',
  help: 'Total reconciliation job runs',
  labelNames: ['status'],
  registers: [registry],
});

export const reconciliationLastRunTs = new Gauge({
  name: 'reconciliation_last_run_timestamp_seconds',
  help: 'Unix timestamp of the last reconciliation run',
  registers: [registry],
});

export const reconciliationAlertActive = new Gauge({
  name: 'reconciliation_alert_active',
  help: '1 if drift exceeds threshold and an alert is active, 0 otherwise',
  registers: [registry],
});

// ── Config ─────────────────────────────────────────────────────────────────

export interface ReconciliationConfig {
  /** How many group IDs to sample per run. Use 0 for all. Default: 50 */
  sampleSize: number;
  /** Drift count above which an alert is raised. Default: 3 */
  driftThreshold: number;
  /** Interval between runs in ms. Default: 15 minutes */
  intervalMs: number;
  /** Soroban contract ID to query */
  contractId: string;
  /**
   * Retry policy applied to on-chain reads. Delegated to the shared
   * `lib/retry_policies` implementation so reconciliation does not carry its
   * own duplicated backoff logic. Defaults to a bounded exponential policy.
   */
  retryPolicy: RetryPolicy;
}

const DEFAULT_CONFIG: ReconciliationConfig = {
  sampleSize: 50,
  driftThreshold: 3,
  intervalMs: 15 * MS_PER_MINUTE,
  contractId: config.indexer.contractId,
  retryPolicy: {
    maxAttempts: 3,
    baseDelayMs: 200,
    maxDelayMs: 2_000,
    jitter: true,
  },
};

// ── Drift record ────────────────────────────────────────────────────────────

export interface DriftRecord {
  groupId: string;
  field: string;
  onChainValue: unknown;
  dbValue: unknown;
  healed: boolean;
}

export interface ReconciliationResult {
  runAt: Date;
  groupsChecked: number;
  drifted: DriftRecord[];
  healed: number;
  alertRaised: boolean;
}

interface ContractEventDb {
  id: string;
  data: unknown;
  timestamp: Date;
}

interface ContractEventPrismaClient {
  contractEvent: {
    findMany(args: {
      orderBy?: { timestamp: 'asc' | 'desc' };
      take?: number;
      select?: { data: boolean };
    }): Promise<Array<{ data: unknown }>>;
    findFirst(args: {
      where?: { data?: { path?: string[]; equals?: string } };
      orderBy?: { timestamp: 'asc' | 'desc' };
    }): Promise<ContractEventDb | null>;
    update(args: { where: { id: string }; data: { data: unknown } }): Promise<ContractEventDb>;
  };
}

const eventPrisma = prisma as unknown as ContractEventPrismaClient;

// ── ReconciliationService ───────────────────────────────────────────────────

export class ReconciliationService {
  private cfg: ReconciliationConfig;
  private running = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(cfg: Partial<ReconciliationConfig> = {}) {
    this.cfg = { ...DEFAULT_CONFIG, ...cfg };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    logger.info('[Reconciliation] Service started', {
      intervalMs: this.cfg.intervalMs,
      sampleSize: this.cfg.sampleSize,
    });
    void this.tick();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    logger.info('[Reconciliation] Service stopped');
  }

  /** Exposed for on-demand triggering via admin API or tests. */
  async run(): Promise<ReconciliationResult> {
    const runAt = new Date();
    let groupsChecked = 0;
    const drifted: DriftRecord[] = [];
    let healed = 0;

    try {
      // 1. Gather candidate group IDs from the event log
      const groupIds = await this.sampleGroupIds();
      groupsChecked = groupIds.length;

      if (groupIds.length === 0) {
        logger.info('[Reconciliation] No groups to reconcile');
        reconciliationRunsTotal.inc({ status: 'ok' });
        reconciliationLastRunTs.set(Date.now() / 1000);
        reconciliationDriftTotal.set(0);
        return { runAt, groupsChecked: 0, drifted: [], healed: 0, alertRaised: false };
      }

      // 2. For each group, compare on-chain state vs DB
      for (const groupId of groupIds) {
        const records = await this.diffGroup(groupId);
        drifted.push(...records);
      }

      // 3. Auto-heal drifted records
      for (const record of drifted) {
        if (await this.heal(record)) {
          record.healed = true;
          healed++;
          reconciliationHealedTotal.inc();
        }
      }

      // 4. Update metrics
      reconciliationDriftTotal.set(drifted.length);
      reconciliationLastRunTs.set(Date.now() / 1000);
      reconciliationRunsTotal.inc({ status: 'ok' });

      const alertRaised = drifted.length >= this.cfg.driftThreshold;
      reconciliationAlertActive.set(alertRaised ? 1 : 0);

      if (alertRaised) {
        logger.error('[Reconciliation] Drift threshold exceeded — possible indexer bug', {
          drifted: drifted.length,
          threshold: this.cfg.driftThreshold,
          groups: drifted.map((d) => d.groupId),
        });
      } else if (drifted.length > 0) {
        logger.warn('[Reconciliation] Drift detected and healed', {
          drifted: drifted.length,
          healed,
        });
      } else {
        logger.info('[Reconciliation] Run complete — no drift', { groupsChecked });
      }

      return { runAt, groupsChecked, drifted, healed, alertRaised };
    } catch (err) {
      reconciliationRunsTotal.inc({ status: 'error' });
      logger.error('[Reconciliation] Run failed', { error: String(err) });
      throw err;
    }
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private async tick(): Promise<void> {
    if (!this.running) return;
    try {
      await this.run();
    } catch {
      /* already logged */
    }
    this.timer = setTimeout(() => void this.tick(), this.cfg.intervalMs);
  }

  /**
   * Sample group IDs from the ContractEvent table.
   * Uses the most-recently-seen group IDs to focus on active state.
   */
  private async sampleGroupIds(): Promise<string[]> {
    const take = this.cfg.sampleSize > 0 ? this.cfg.sampleSize : 10_000;

    // Extract distinct groupIds from recent event data payloads
    const events = await eventPrisma.contractEvent.findMany({
      orderBy: { timestamp: 'desc' },
      take: take * 10, // over-fetch to get enough distinct groups
      select: { data: true },
    });

    const seen = new Set<string>();
    for (const e of events) {
      const d = e.data as Record<string, unknown>;
      const gid = d?.groupId ?? d?.group_id ?? d?.group;
      if (gid && typeof gid === 'string') {
        seen.add(gid);
        if (seen.size >= take) break;
      }
    }

    return [...seen];
  }

  /**
   * Compare on-chain group state against DB state for a single group.
   * Returns any drift records found.
   *
   * On-chain read: calls `get_group(groupId)` on the Soroban contract.
   * DB state: most recent ContractEvent row for the group.
   */
  private async diffGroup(groupId: string): Promise<DriftRecord[]> {
    const drifted: DriftRecord[] = [];

    // DB: latest contribution-related event for this group
    const dbEvent = await eventPrisma.contractEvent.findFirst({
      where: { data: { path: ['groupId'], equals: groupId } },
      orderBy: { timestamp: 'desc' },
    });

    if (!dbEvent) return [];

    // On-chain: call get_group view function
    let onChainState: Record<string, unknown> | null = null;
    try {
      onChainState = await this.fetchOnChainGroupState(groupId);
    } catch (err) {
      logger.warn('[Reconciliation] Could not read on-chain state', {
        groupId,
        error: String(err),
      });
      return [];
    }

    if (!onChainState) return [];

    // Compare fields present in both the DB event data and on-chain response
    const dbData = dbEvent.data as Record<string, unknown>;
    const COMPARABLE_FIELDS = ['status', 'memberCount', 'totalContributions', 'cycleIndex'];

    for (const field of COMPARABLE_FIELDS) {
      const dbVal = dbData[field];
      const chainVal = onChainState[field];
      if (dbVal !== undefined && chainVal !== undefined && String(dbVal) !== String(chainVal)) {
        drifted.push({ groupId, field, onChainValue: chainVal, dbValue: dbVal, healed: false });
      }
    }

    return drifted;
  }

  /**
   * Fetch group state from on-chain via Soroban RPC simulation.
   * Returns null if the contract / group does not exist.
   *
   * RPC errors are allowed to escape the pooled call so the Soroban circuit
   * breaker can count them (#1511); a swallowed error would look like a
   * successful empty read and the circuit would never trip. On failure or an
   * open circuit we degrade to the last known group state from cache, and
   * return null only when there is nothing cached either.
   */
  private async fetchOnChainGroupState(groupId: string): Promise<Record<string, unknown> | null> {
    if (!this.cfg.contractId || this.cfg.contractId === 'CA...') {
      // No real contract configured — skip on-chain check gracefully
      return null;
    }

    try {
      // Retries are delegated to the shared retry policy so backoff behaviour
      // stays consistent with the job handlers in `src/jobs`.
      const state = await withRetry(
        () =>
          getSorobanPool().withClient(async (client) => {
            const contract = new Contract(this.cfg.contractId);
            const op = contract.call('get_group', xdr.ScVal.scvString(groupId));
            const tx = {
              operations: [op],
              sourceAccount: this.cfg.contractId,
            };

            const rpcClient = client as unknown as {
              simulateTransaction: (
                txPayload: unknown
              ) => Promise<{ result?: { retval?: unknown } }>;
            };
            const sim = await rpcClient.simulateTransaction(tx);
            if (!sim?.result?.retval) return null;

            return scValToNative(sim.result.retval as xdr.ScVal) as Record<string, unknown>;
          }, 'get_group'),
        {
          ...this.cfg.retryPolicy,
          // Circuit-open errors are terminal: retrying them only delays the
          // fallback to cached state.
          shouldRetry: (err) => !isCircuitOpenError(err),
        }
      );

      if (state !== null) {
        // Prime the cache so a later outage has something to fall back to.
        await GroupStateCache.set(this.cfg.contractId, groupId, state).catch(() => undefined);
      }
      return state;
    } catch (err) {
      const reason = isCircuitOpenError(err) ? 'circuit_open' : 'call_failed';
      const cached = await GroupStateCache.get<Record<string, unknown>>(
        this.cfg.contractId,
        groupId
      ).catch(() => null);

      circuitBreakerFallbacksTotal.inc({
        breaker: 'soroban_rpc',
        outcome: cached === null ? `${reason}_miss` : `${reason}_hit`,
      });
      if (cached !== null) cacheStaleReadsTotal.inc({ cache: 'group_state' });

      logger.warn(
        `[reconciliation] on-chain read for ${groupId} degraded (${reason}); using ${cached === null ? 'no' : 'cached'} state`
      );
      return cached;
    }
  }

  /**
   * Auto-heal a drift record by updating the most recent ContractEvent's data
   * to reflect on-chain truth. This is conservative: we only patch the specific
   * drifted field in the JSON data blob.
   */
  private async heal(record: DriftRecord): Promise<boolean> {
    try {
      const latest = await eventPrisma.contractEvent.findFirst({
        where: { data: { path: ['groupId'], equals: record.groupId } },
        orderBy: { timestamp: 'desc' },
      });

      if (!latest) return false;

      const updatedData = {
        ...(latest.data as Record<string, unknown>),
        [record.field]: record.onChainValue,
      };

      await eventPrisma.contractEvent.update({
        where: { id: latest.id },
        data: { data: updatedData },
      });

      logger.info('[Reconciliation] Healed drift', {
        groupId: record.groupId,
        field: record.field,
        from: record.dbValue,
        to: record.onChainValue,
      });

      return true;
    } catch (err) {
      logger.error('[Reconciliation] Heal failed', {
        groupId: record.groupId,
        field: record.field,
        error: String(err),
      });
      return false;
    }
  }
}

// ── Singleton ─────────────────────────────────────────────────────────────────

let _reconciliation: ReconciliationService | null = null;

export function getReconciliationService(): ReconciliationService | null {
  return _reconciliation;
}

export function initReconciliationService(
  cfg?: Partial<ReconciliationConfig>
): ReconciliationService {
  if (!_reconciliation) {
    _reconciliation = new ReconciliationService(cfg);
  }
  return _reconciliation;
}
