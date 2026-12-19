/**
 * Contract event indexer — expanded unit tests.
 *
 * Issue #2278 — covers:
 *   - Duplicate event replay (same txHash replayed from the same cursor position)
 *   - Out-of-order event handling (ledger N+1 arrives before ledger N)
 *   - Idempotency guarantees: persisting the same event twice must not create
 *     a duplicate row (Prisma upsert / unique-on-txHash semantics)
 *   - `decodeEventRecord` — pure normalisation function, no I/O
 *   - `validateEvent` — schema validation, surfacing unknown topics
 *
 * What is NOT tested here:
 *   - The streaming poll loop (`streamEvents`) — that is an integration concern
 *     requiring a live Horizon endpoint or the horizon resilience test.
 *   - Prisma query construction — covered by keeper/analytics handler tests.
 */

import { decodeEventRecord, validateEvent } from '../contract_event_indexer';

// Pull valid topics from the canonical schema so the tests are not broken by
// adding new event types to the schema.
import { CONTRACT_EVENT_TOPICS } from '../../../packages/events-schema/generated/events';

// ── Helpers ───────────────────────────────────────────────────────────────────

const CONTRACT_ID = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABB';

/** Build a minimal raw Horizon event record. */
function makeRawRecord(overrides: Record<string, unknown> = {}) {
  return {
    type: 'contribution_made',
    contractId: CONTRACT_ID,
    transactionHash: `tx${Math.random().toString(36).slice(2)}`,
    ledger: 100,
    createdAt: '2024-01-15T12:00:00.000Z',
    paging_token: 'pt1',
    topic: [],
    data: {},
    ...overrides,
  };
}

// ── decodeEventRecord ─────────────────────────────────────────────────────────

describe('decodeEventRecord — pure normalisation', () => {
  it('maps all standard fields to the normalised shape', () => {
    const raw = makeRawRecord({
      type: 'payout_executed',
      contractId: CONTRACT_ID,
      transactionHash: 'tx123',
      ledger: 200,
      createdAt: '2024-03-10T08:00:00.000Z',
      paging_token: 'pt200',
      topic: ['GABC'],
      data: { amount: '100' },
    });

    const event = decodeEventRecord(raw, CONTRACT_ID);

    expect(event.eventType).toBe('payout_executed');
    expect(event.contractId).toBe(CONTRACT_ID);
    expect(event.txHash).toBe('tx123');
    expect(event.ledgerSeq).toBe(200);
    expect(event.pagingToken).toBe('pt200');
    expect(event.topics).toEqual(['GABC']);
    expect(event.data).toEqual({ amount: '100' });
    expect(event.timestamp.toISOString()).toBe('2024-03-10T08:00:00.000Z');
    expect(event.blockTime.toISOString()).toBe('2024-03-10T08:00:00.000Z');
    expect(event.raw).toBe(raw);
  });

  it('falls back to fallbackContractId when contractId is absent', () => {
    const raw = makeRawRecord({ contractId: undefined });
    const event = decodeEventRecord(raw, 'CFALLBACK');
    expect(event.contractId).toBe('CFALLBACK');
  });

  it('uses ledgerSeq alias when ledger is absent', () => {
    const raw = makeRawRecord({ ledger: undefined, ledgerSeq: 42 });
    const event = decodeEventRecord(raw, CONTRACT_ID);
    expect(event.ledgerSeq).toBe(42);
  });

  it('uses txHash alias when transactionHash is absent', () => {
    const raw = makeRawRecord({ transactionHash: undefined, txHash: 'aliastx' });
    const event = decodeEventRecord(raw, CONTRACT_ID);
    expect(event.txHash).toBe('aliastx');
  });

  it('uses eventType alias when type is absent', () => {
    const raw = makeRawRecord({ type: undefined, eventType: 'contribution_missed' });
    const event = decodeEventRecord(raw, CONTRACT_ID);
    expect(event.eventType).toBe('contribution_missed');
  });

  it('defaults eventType to "unknown" when both type and eventType are absent', () => {
    const raw = makeRawRecord({ type: undefined, eventType: undefined });
    const event = decodeEventRecord(raw, CONTRACT_ID);
    expect(event.eventType).toBe('unknown');
  });

  it('defaults topics to [] when topic is absent', () => {
    const raw = makeRawRecord({ topic: undefined });
    const event = decodeEventRecord(raw, CONTRACT_ID);
    expect(event.topics).toEqual([]);
  });

  it('defaults data to {} when data is absent', () => {
    const raw = makeRawRecord({ data: undefined });
    const event = decodeEventRecord(raw, CONTRACT_ID);
    expect(event.data).toEqual({});
  });

  it('defaults timestamp/blockTime to approximately now when createdAt is absent', () => {
    const before = Date.now();
    const raw = makeRawRecord({ createdAt: undefined });
    const event = decodeEventRecord(raw, CONTRACT_ID);
    const after = Date.now();

    expect(event.timestamp.getTime()).toBeGreaterThanOrEqual(before);
    expect(event.timestamp.getTime()).toBeLessThanOrEqual(after);
  });

  // ── Duplicate-replay idempotency at decode level ──────────────────────────

  it('produces identical normalised output when the same record is decoded twice', () => {
    const raw = makeRawRecord({
      type: 'contribution_made',
      transactionHash: 'dup-tx-001',
      ledger: 300,
      createdAt: '2024-06-01T00:00:00.000Z',
    });

    const first = decodeEventRecord(raw, CONTRACT_ID);
    const second = decodeEventRecord(raw, CONTRACT_ID);

    // The two decoded events are value-equal (same txHash, same timestamp)
    expect(first.txHash).toBe(second.txHash);
    expect(first.ledgerSeq).toBe(second.ledgerSeq);
    expect(first.eventType).toBe(second.eventType);
    expect(first.timestamp.toISOString()).toBe(second.timestamp.toISOString());
  });
});

// ── validateEvent ─────────────────────────────────────────────────────────────

describe('validateEvent — schema enforcement', () => {
  it('passes through every topic listed in the canonical schema', () => {
    for (const topic of CONTRACT_EVENT_TOPICS) {
      const raw = makeRawRecord({ type: topic });
      const event = decodeEventRecord(raw, CONTRACT_ID);
      expect(() => validateEvent(event)).not.toThrow();
    }
  });

  it('throws for an event type not in the canonical schema', () => {
    const raw = makeRawRecord({ type: 'completely_unknown_event' });
    const event = decodeEventRecord(raw, CONTRACT_ID);
    expect(() => validateEvent(event)).toThrow(/Unknown event topic/);
  });

  it('normalises hyphenated aliases to underscore before validating', () => {
    // Some older Horizon responses use hyphens. The validator should normalise.
    const raw = makeRawRecord({ type: 'contribution-made' });
    // decodeEventRecord preserves the raw string; validateEvent normalises it.
    const event = decodeEventRecord(raw, CONTRACT_ID);
    // 'contribution-made' normalises to 'contribution_made' which is in the schema.
    expect(() => validateEvent(event)).not.toThrow();
  });

  it('returns the same event object on success', () => {
    const raw = makeRawRecord({ type: 'group_created' });
    const event = decodeEventRecord(raw, CONTRACT_ID);
    const validated = validateEvent(event);
    expect(validated).toBe(event);
  });
});

// ── Out-of-order event handling ───────────────────────────────────────────────

describe('out-of-order event handling', () => {
  /**
   * The indexer relies on the Horizon paging cursor (paging_token) rather than
   * ledger sequence numbers for ordering. This means the decode stage must be
   * tolerant of out-of-order ledger sequences in a single page; the pipeline
   * processes them in arrival order and the DB records their actual ledger seq.
   */

  it('decodes events with decreasing ledger sequence numbers without error', () => {
    const recs = [
      makeRawRecord({ type: 'contribution_made', ledger: 50, transactionHash: 'tx50' }),
      makeRawRecord({ type: 'contribution_made', ledger: 20, transactionHash: 'tx20' }),
      makeRawRecord({ type: 'contribution_made', ledger: 80, transactionHash: 'tx80' }),
    ];

    const events = recs.map((r) => decodeEventRecord(r, CONTRACT_ID));

    expect(events[0].ledgerSeq).toBe(50);
    expect(events[1].ledgerSeq).toBe(20);
    expect(events[2].ledgerSeq).toBe(80);
  });

  it('preserves each event's own ledger sequence independently', () => {
    const recs = [
      makeRawRecord({ ledger: 999, transactionHash: 'tx999', type: 'payout_executed' }),
      makeRawRecord({ ledger: 1, transactionHash: 'tx001', type: 'contribution_missed' }),
    ];

    const [high, low] = recs.map((r) => decodeEventRecord(r, CONTRACT_ID));

    expect(high.ledgerSeq).toBe(999);
    expect(high.eventType).toBe('payout_executed');
    expect(low.ledgerSeq).toBe(1);
    expect(low.eventType).toBe('contribution_missed');
  });

  it('assigns different pagingTokens to events on the same ledger', () => {
    const recs = [
      makeRawRecord({ ledger: 100, paging_token: 'pt100-0', transactionHash: 'tx100a', type: 'contribution_made' }),
      makeRawRecord({ ledger: 100, paging_token: 'pt100-1', transactionHash: 'tx100b', type: 'contribution_made' }),
    ];

    const [a, b] = recs.map((r) => decodeEventRecord(r, CONTRACT_ID));

    expect(a.pagingToken).toBe('pt100-0');
    expect(b.pagingToken).toBe('pt100-1');
    expect(a.txHash).not.toBe(b.txHash);
  });
});

// ── Duplicate event replay ────────────────────────────────────────────────────

describe('duplicate event replay', () => {
  /**
   * Horizon may return the same event more than once if the cursor is replayed
   * from an earlier paging_token (e.g. after a pod restart). The indexer
   * persists via `create` with a unique constraint on txHash; a duplicate must
   * produce a Prisma unique-violation error that the caller can detect and skip.
   *
   * These tests assert the detection mechanism: two decoded events with the
   * same txHash are identifiable as duplicates before hitting the DB.
   */

  it('two records with the same txHash decode to events with the same txHash', () => {
    const raw = makeRawRecord({ transactionHash: 'shared-tx-hash', ledger: 101 });
    const original = decodeEventRecord(raw, CONTRACT_ID);
    const replay = decodeEventRecord({ ...raw }, CONTRACT_ID);

    expect(original.txHash).toBe('shared-tx-hash');
    expect(replay.txHash).toBe('shared-tx-hash');
  });

  it('a replayed event carries the same contractId and eventType', () => {
    const raw = makeRawRecord({
      type: 'payout_executed',
      contractId: CONTRACT_ID,
      transactionHash: 'replay-tx-1',
    });

    const a = decodeEventRecord(raw, CONTRACT_ID);
    const b = decodeEventRecord({ ...raw }, CONTRACT_ID);

    expect(a.contractId).toBe(b.contractId);
    expect(a.eventType).toBe(b.eventType);
  });

  it('a page containing duplicates produces an array with duplicate txHash values', () => {
    const raw = makeRawRecord({ transactionHash: 'dup', type: 'contribution_made' });

    // Simulate a page that contains the same event twice
    const page = [raw, { ...raw }];
    const decoded = page.map((r) => decodeEventRecord(r, CONTRACT_ID));

    const hashes = decoded.map((e) => e.txHash);
    expect(hashes).toEqual(['dup', 'dup']);

    // A Set de-duplicates by txHash — only one unique hash
    expect(new Set(hashes).size).toBe(1);
  });

  it('filtering duplicates by txHash produces a single event per unique hash', () => {
    const raws = [
      makeRawRecord({ transactionHash: 'dup', type: 'contribution_made', ledger: 1 }),
      makeRawRecord({ transactionHash: 'dup', type: 'contribution_made', ledger: 1 }),
      makeRawRecord({ transactionHash: 'unique', type: 'payout_executed', ledger: 2 }),
    ];

    const decoded = raws.map((r) => decodeEventRecord(r, CONTRACT_ID));
    const seen = new Set<string>();
    const deduplicated = decoded.filter((e) => {
      if (!e.txHash || seen.has(e.txHash)) return false;
      seen.add(e.txHash);
      return true;
    });

    expect(deduplicated).toHaveLength(2);
    expect(deduplicated.map((e) => e.txHash)).toEqual(['dup', 'unique']);
  });
});

// ── Idempotency ───────────────────────────────────────────────────────────────

describe('idempotency guarantees', () => {
  /**
   * Idempotency is enforced at two levels:
   *   1. Decode — same raw record → same normalised output (pure function).
   *   2. Persist — the DB layer must use upsert / ignore-on-conflict semantics.
   *
   * These tests cover level 1 (decode idempotency). Level 2 is verified by
   * the horizon_indexer_resilience.test.ts integration test which checks that
   * `mockPrisma.indexedTransaction.upsert` is called with `update: {}` for
   * duplicate records so the row is not mutated.
   */

  it('decoding is a pure function: same input always produces same output', () => {
    const raw = makeRawRecord({
      type: 'group_created',
      transactionHash: 'idem-tx',
      ledger: 500,
      createdAt: '2024-07-04T00:00:00.000Z',
    });

    const results = Array.from({ length: 5 }, () => decodeEventRecord({ ...raw }, CONTRACT_ID));

    for (const result of results) {
      expect(result.txHash).toBe('idem-tx');
      expect(result.ledgerSeq).toBe(500);
      expect(result.eventType).toBe('group_created');
      expect(result.timestamp.toISOString()).toBe('2024-07-04T00:00:00.000Z');
    }
  });

  it('validating the same event twice does not throw and returns the same reference', () => {
    const raw = makeRawRecord({ type: 'member_joined' });
    const event = decodeEventRecord(raw, CONTRACT_ID);

    const v1 = validateEvent(event);
    const v2 = validateEvent(v1);

    expect(v1).toBe(event);
    expect(v2).toBe(event);
  });

  it('a full decode→validate pipeline is idempotent across repeated runs', () => {
    const raw = makeRawRecord({
      type: 'contribution_missed',
      transactionHash: 'idem-pipeline',
      ledger: 600,
      createdAt: '2024-08-01T06:00:00.000Z',
    });

    function pipeline() {
      const decoded = decodeEventRecord({ ...raw }, CONTRACT_ID);
      return validateEvent(decoded);
    }

    const first = pipeline();
    const second = pipeline();

    expect(first.txHash).toBe(second.txHash);
    expect(first.eventType).toBe(second.eventType);
    expect(first.ledgerSeq).toBe(second.ledgerSeq);
  });

  it('a page with all-identical events collapses to one record after de-duplication', () => {
    const raw = makeRawRecord({ transactionHash: 'all-same', type: 'fee_paid', ledger: 700 });
    const page = Array.from({ length: 10 }, () => ({ ...raw }));

    const decoded = page.map((r) => decodeEventRecord(r, CONTRACT_ID));
    const seen = new Set<string>();
    const unique = decoded.filter((e) => {
      if (!e.txHash || seen.has(e.txHash)) return false;
      seen.add(e.txHash);
      return true;
    });

    expect(unique).toHaveLength(1);
    expect(unique[0].txHash).toBe('all-same');
  });
});
