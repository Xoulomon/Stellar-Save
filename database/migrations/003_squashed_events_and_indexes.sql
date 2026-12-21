-- Migration: 003_squashed_events_and_indexes.sql
-- Squashes migrations 001 and 002 into a single consolidated migration
-- Issue #2243 — database maintainability improvements
--
-- This migration combines:
--   - 001_create_events_table.sql (events table creation)
--   - 002_add_missing_indexes.sql (additional indexes)
--
-- Rationale: Squashing obsolete migrations reduces complexity for fresh
-- database setups and simplifies the migration history. This is safe to apply
-- on existing databases (all statements are idempotent with IF NOT EXISTS).
--
-- Apply:  psql -U <user> -d <dbname> -f database/migrations/003_squashed_events_and_indexes.sql
-- Rollback: psql -U <user> -d <dbname> -f database/migrations/003_squashed_events_and_indexes.down.sql

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- TABLE: events
-- Off-chain indexing of Soroban contract events for analytics dashboard
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS events (
    id               BIGSERIAL PRIMARY KEY,
    group_id         BIGINT        NOT NULL,
    member_address   VARCHAR(56)   NOT NULL,  -- Stellar address (G... format, max 56 chars)
    event_type       VARCHAR(64)   NOT NULL,  -- e.g. 'ContributionMade', 'PayoutExecuted'
    amount           NUMERIC(20,7),           -- XLM amount in stroops / 10^7
    cycle            INTEGER,
    ledger_sequence  BIGINT        NOT NULL,
    transaction_hash VARCHAR(64)   NOT NULL,
    contract_id      VARCHAR(56),             -- Contract address for contract-scoped queries
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    raw_payload      JSONB                    -- full event payload for flexibility
);

-- ─────────────────────────────────────────────────────────────────────────────
-- TABLE: contract_events
-- Dedicated table for contract-emitted events (source of truth)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS contract_events (
    id               BIGSERIAL PRIMARY KEY,
    contract_id      VARCHAR(56)   NOT NULL,
    event_type       VARCHAR(64)   NOT NULL,
    ledger_sequence  BIGINT        NOT NULL,
    transaction_hash VARCHAR(64)   NOT NULL,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    event_data       JSONB         NOT NULL
);

-- ─────────────────────────────────────────────────────────────────────────────
-- INDEXES: events table
-- ─────────────────────────────────────────────────────────────────────────────

-- Index 1: Cycle analytics queries (from 001)
-- Supports dashboard queries by group, event type, and time range
CREATE INDEX IF NOT EXISTS idx_events_cycle_analytics
    ON events (group_id, event_type, created_at DESC);

-- Index 2: Member history queries (from 001)
-- Supports per-member history lookups filtered by event type
CREATE INDEX IF NOT EXISTS idx_events_member_history
    ON events (member_address, event_type);

-- Index 3: Transaction-hash lookup for indexer idempotency (from 002)
-- High-cardinality; plain btree, not UNIQUE (one tx can emit multiple events)
CREATE INDEX IF NOT EXISTS idx_events_transaction_hash
    ON events (transaction_hash);

-- Index 4: Indexer cursor / reorg scan by ledger sequence (from 002)
-- Supports "resume from ledger N" on startup and after reorgs
CREATE INDEX IF NOT EXISTS idx_events_ledger_sequence
    ON events (ledger_sequence);

-- Index 5: Per-group cycle payout lookup (from 002)
-- Query shape: "all events for group G in cycle C"
CREATE INDEX IF NOT EXISTS idx_events_group_cycle
    ON events (group_id, cycle);

-- Index 6: Platform-wide activity feed (from 002)
-- Admin/analytics "recent activity across all groups" feed
CREATE INDEX IF NOT EXISTS idx_events_type_created
    ON events (event_type, created_at DESC);

-- Index 7: Contract-scoped event feed (from 002)
-- Query: "events for contract C of type T, newest first"
CREATE INDEX IF NOT EXISTS idx_events_contract_type_created
    ON events (contract_id, event_type, created_at DESC);

-- ─────────────────────────────────────────────────────────────────────────────
-- INDEXES: contract_events table
-- ─────────────────────────────────────────────────────────────────────────────

-- Index 8: Contract-scoped contract_events feed (from 002)
-- Mirrors Index 7 for contract_events table
CREATE INDEX IF NOT EXISTS idx_contract_events_contract_type_created
    ON contract_events (contract_id, event_type, created_at DESC);

-- Index 9: Transaction-hash lookup for indexer idempotency (from 002)
-- Mirrors Index 3 for contract_events table
CREATE INDEX IF NOT EXISTS idx_contract_events_transaction_hash
    ON contract_events (transaction_hash);

-- Index 10: Ledger-sequence range scan for indexer (from 002)
-- Mirrors Index 4 for contract_events table
CREATE INDEX IF NOT EXISTS idx_contract_events_ledger_sequence
    ON contract_events (ledger_sequence);

-- ─────────────────────────────────────────────────────────────────────────────
-- COMMENTS
-- ─────────────────────────────────────────────────────────────────────────────

COMMENT ON TABLE events IS 'Off-chain index of Soroban contract events for analytics (squashed from migrations 001 + 002).';
COMMENT ON TABLE contract_events IS 'Source of truth for contract-emitted events.';

COMMENT ON INDEX idx_events_cycle_analytics IS 'Cycle analytics dashboard queries (group_id, event_type, created_at).';
COMMENT ON INDEX idx_events_member_history IS 'Member history queries (member_address, event_type).';
COMMENT ON INDEX idx_events_transaction_hash IS 'Indexer idempotency check (issue #42).';
COMMENT ON INDEX idx_events_ledger_sequence IS 'Indexer resume-from-ledger / reorg scan (issue #42).';
COMMENT ON INDEX idx_events_group_cycle IS 'Per-group cycle payout lookup (issue #42).';
COMMENT ON INDEX idx_events_type_created IS 'Platform-wide activity feed, not group-scoped (issue #42).';
COMMENT ON INDEX idx_events_contract_type_created IS 'Contract-scoped event feed, newest first (issue #2224).';

COMMENT ON INDEX idx_contract_events_contract_type_created IS 'Contract-scoped contract_events feed (issue #2224).';
COMMENT ON INDEX idx_contract_events_transaction_hash IS 'Indexer idempotency check on contract_events (issue #2224).';
COMMENT ON INDEX idx_contract_events_ledger_sequence IS 'Indexer resume-from-ledger on contract_events (issue #2224).';

COMMIT;
