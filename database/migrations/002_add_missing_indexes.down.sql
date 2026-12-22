-- Migration Rollback: 002_add_missing_indexes.down.sql
-- Rolls back the indexes added in 002_add_missing_indexes.sql
-- Issue #2243 — enhanced rollback script with verification
--
-- This rollback is safe and non-destructive — it only removes indexes,
-- not data. The events and contract_events tables remain intact with their
-- original indexes from migration 001.
--
-- Rollback: psql -U <user> -d <dbname> -f database/migrations/002_add_missing_indexes.down.sql

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- SAFETY CHECK: Log current index sizes before dropping
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
    idx_record RECORD;
BEGIN
    RAISE NOTICE 'Dropping indexes added in migration 002...';
    FOR idx_record IN 
        SELECT indexname, pg_size_pretty(pg_relation_size(indexname::regclass)) as size
        FROM pg_indexes 
        WHERE indexname IN (
            'idx_events_transaction_hash',
            'idx_events_ledger_sequence',
            'idx_events_group_cycle',
            'idx_events_type_created',
            'idx_events_contract_type_created',
            'idx_contract_events_contract_type_created',
            'idx_contract_events_transaction_hash',
            'idx_contract_events_ledger_sequence'
        )
    LOOP
        RAISE NOTICE '  - %: %', idx_record.indexname, idx_record.size;
    END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- DROP INDEXES: events table
-- ─────────────────────────────────────────────────────────────────────────────

DROP INDEX IF EXISTS idx_events_transaction_hash;
DROP INDEX IF EXISTS idx_events_ledger_sequence;
DROP INDEX IF EXISTS idx_events_group_cycle;
DROP INDEX IF EXISTS idx_events_type_created;
DROP INDEX IF EXISTS idx_events_contract_type_created;

-- ─────────────────────────────────────────────────────────────────────────────
-- DROP INDEXES: contract_events table
-- ─────────────────────────────────────────────────────────────────────────────

DROP INDEX IF EXISTS idx_contract_events_contract_type_created;
DROP INDEX IF EXISTS idx_contract_events_transaction_hash;
DROP INDEX IF EXISTS idx_contract_events_ledger_sequence;

COMMIT;

-- ─────────────────────────────────────────────────────────────────────────────
-- POST-ROLLBACK VERIFICATION
-- ─────────────────────────────────────────────────────────────────────────────
-- Verify indexes were dropped:
--   SELECT indexname FROM pg_indexes 
--   WHERE tablename IN ('events', 'contract_events')
--   ORDER BY indexname;
--
-- Expected remaining indexes (from migration 001):
--   - idx_events_cycle_analytics
--   - idx_events_member_history
--
-- Verify tables still exist:
--   \dt events
--   \dt contract_events
--
-- Check query plans to confirm indexes are gone:
--   EXPLAIN SELECT * FROM events WHERE transaction_hash = 'abc';
--   -- Should show "Seq Scan" instead of "Index Scan"
