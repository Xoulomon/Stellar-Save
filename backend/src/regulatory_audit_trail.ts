/**
 * regulatory_audit_trail.ts
 *
 * Regulatory-compliant audit trail for financial operations.
 * Covers immutable event logging, retention policies, and report generation.
 *
 * closes #1178
 */

import { createHash } from 'crypto';
import { runInTransaction } from './db/transaction';
import { config } from './config';

// ---------- Types ----------

export type FinancialEventType =
  | 'group.created'
  | 'member.joined'
  | 'contribution.received'
  | 'payout.executed'
  | 'group.paused'
  | 'group.unpaused'
  | 'group.completed';

export interface FinancialAuditEvent {
  id: string;
  timestamp: string; // ISO-8601
  eventType: FinancialEventType;
  actorAddress: string;
  groupId: number;
  amount?: string; // in stroops
  recipient?: string;
  txHash?: string;
  metadata: Record<string, unknown>;
  hash: string; // SHA-256 chain link
  prevHash: string;
}

export interface RetentionPolicy {
  retainDays: number; // regulatory minimum (e.g. 7 years = 2555 days)
  archiveAfterDays: number;
}

export const DEFAULT_RETENTION: RetentionPolicy = {
  retainDays: 2555, // 7 years
  archiveAfterDays: 365,
};

// ---------- In-memory store (replace with DB in production) ----------

const auditLog: FinancialAuditEvent[] = [];
let lastHash = '0'.repeat(64);

// ---------- Immutable event recorder ----------

export function recordFinancialEvent(
  params: Omit<FinancialAuditEvent, 'id' | 'timestamp' | 'hash' | 'prevHash'>
): FinancialAuditEvent {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const timestamp = new Date().toISOString();
  const payload = [
    lastHash,
    id,
    params.actorAddress,
    params.eventType,
    params.groupId,
    timestamp,
  ].join('|');
  const hash = createHash('sha256').update(payload).digest('hex');

  const event: FinancialAuditEvent = { ...params, id, timestamp, hash, prevHash: lastHash };
  auditLog.push(event);
  lastHash = hash;
  return event;
}

// ---------- Integrity verification ----------

export function verifyAuditChain(): { valid: boolean; firstInvalidIndex?: number } {
  let prev = '0'.repeat(64);
  for (let i = 0; i < auditLog.length; i++) {
    const e = auditLog[i];
    const payload = [prev, e.id, e.actorAddress, e.eventType, e.groupId, e.timestamp].join('|');
    const expected = createHash('sha256').update(payload).digest('hex');
    if (e.hash !== expected || e.prevHash !== prev) {
      return { valid: false, firstInvalidIndex: i };
    }
    prev = e.hash;
  }
  return { valid: true };
}

// ---------- Report generators ----------

export interface AuditReport {
  generatedAt: string;
  periodStart: string;
  periodEnd: string;
  totalEvents: number;
  totalContributions: number;
  totalPayouts: number;
  contributionVolumeStroops: bigint;
  payoutVolumeStroops: bigint;
  events: FinancialAuditEvent[];
}

export function generateRegulatoryReport(periodStart: Date, periodEnd: Date): AuditReport {
  const filtered = auditLog.filter((e) => {
    const t = new Date(e.timestamp).getTime();
    return t >= periodStart.getTime() && t <= periodEnd.getTime();
  });

  let contributionVolumeStroops = BigInt(0);
  let payoutVolumeStroops = BigInt(0);

  for (const e of filtered) {
    if (e.eventType === 'contribution.received' && e.amount) {
      contributionVolumeStroops += BigInt(e.amount);
    }
    if (e.eventType === 'payout.executed' && e.amount) {
      payoutVolumeStroops += BigInt(e.amount);
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    periodStart: periodStart.toISOString(),
    periodEnd: periodEnd.toISOString(),
    totalEvents: filtered.length,
    totalContributions: filtered.filter((e) => e.eventType === 'contribution.received').length,
    totalPayouts: filtered.filter((e) => e.eventType === 'payout.executed').length,
    contributionVolumeStroops,
    payoutVolumeStroops,
    events: filtered,
  };
}

// ---------- Retention helper ----------

export function getEventsEligibleForArchive(policy = DEFAULT_RETENTION): FinancialAuditEvent[] {
  const archiveCutoff = Date.now() - policy.archiveAfterDays * 86_400_000;
  return auditLog.filter((e) => new Date(e.timestamp).getTime() < archiveCutoff);
}

export function getAuditLog(): readonly FinancialAuditEvent[] {
  return auditLog;
}

// ---------- Transactional persistence ----------

export interface AuditPersistenceClient {
  auditEvent: {
    create(args: { data: FinancialAuditEvent }): Promise<FinancialAuditEvent>;
  };
  auditChainHead: {
    upsert(args: {
      where: { id: string };
      create: { id: string; lastHash: string };
      update: { lastHash: string };
    }): Promise<unknown>;
  };
}

/**
 * Persist a financial audit event and advance the chain head atomically.
 * Both writes run inside a single Prisma transaction so a failure in either
 * leaves the audit chain consistent (no dangling event or stale head).
 */
export async function persistFinancialEvent(
  client: AuditPersistenceClient,
  params: Omit<FinancialAuditEvent, 'id' | 'timestamp' | 'hash' | 'prevHash'>
): Promise<FinancialAuditEvent> {
  return runInTransaction(async (tx) => {
    const event = recordFinancialEvent(params);
    await tx.auditEvent.create({ data: event });
    await tx.auditChainHead.upsert({
      where: { id: 'head' },
      create: { id: 'head', lastHash: event.hash },
      update: { lastHash: event.hash },
    });
    return event;
  }, client);
}

/**
 * Persist a batch of events atomically. If any write fails, the whole batch
 * is rolled back and the in-memory chain is restored to its prior state.
 */
export async function persistFinancialEventsBatch(
  client: AuditPersistenceClient,
  batch: Array<Omit<FinancialAuditEvent, 'id' | 'timestamp' | 'hash' | 'prevHash'>>
): Promise<FinancialAuditEvent[]> {
  const priorLogLength = auditLog.length;
  const priorLastHash = lastHash;
  try {
    return await runInTransaction(async (tx) => {
      const events: FinancialAuditEvent[] = [];
      for (const params of batch) {
        const event = recordFinancialEvent(params);
        await tx.auditEvent.create({ data: event });
        events.push(event);
      }
      const head = events[events.length - 1];
      if (head) {
        await tx.auditChainHead.upsert({
          where: { id: 'head' },
          create: { id: 'head', lastHash: head.hash },
          update: { lastHash: head.hash },
        });
      }
      return events;
    }, client);
  } catch (err) {
    // Roll back in-memory chain state to keep it consistent with the DB.
    auditLog.length = priorLogLength;
    lastHash = priorLastHash;
    throw err;
  }
}

// ---------- Configuration-backed retention ----------

export function getConfiguredRetention(): RetentionPolicy {
  return {
    retainDays: config.auditRetentionDays,
    archiveAfterDays: config.auditArchiveAfterDays,
  };
}
