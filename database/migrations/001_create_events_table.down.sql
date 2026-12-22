-- Migration Rollback: 001_create_events_table.down.sql
-- Rolls back the events table and associated indexes created in 001_create_events_table.sql
-- Issue #2243 — enhanced rollback script with verification
--
-- WARNING: This will drop the events table and all data it contains.
-- Only run this on test/development databases or with proper backups.
--
-- Rollback: psql -U <user> -d <dbname> -f database/migrations/001_create_events_table.down.sql

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- SAFETY CHECK: Verify no dependent objects exist
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
    -- Check if there are any views depending on events table
    IF EXISTS (
        SELECT 1 FROM pg_depend d
        JOIN pg_class c ON d.refobjid = c.oid
        WHERE c.relname = 'events' AND d.deptype = 'n'
    ) THEN
        RAISE NOTICE 'WARNING: Found dependent objects on events table. Proceeding with DROP CASCADE behavior.';
    END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- DROP INDEXES
-- Drop indexes before table to avoid implicit drops and clearer logs
-- ─────────────────────────────────────────────────────────────────────────────

DROP INDEX IF EXISTS idx_events_member_history;
DROP INDEX IF EXISTS idx_events_cycle_analytics;

-- ─────────────────────────────────────────────────────────────────────────────
-- DROP TABLE
-- ─────────────────────────────────────────────────────────────────────────────

DROP TABLE IF EXISTS events CASCADE;

COMMIT;

-- ─────────────────────────────────────────────────────────────────────────────
-- POST-ROLLBACK VERIFICATION
-- ─────────────────────────────────────────────────────────────────────────────
-- Verify rollback success:
--   \dt events                        -- Should return "Did not find any relation"
--   \di idx_events_cycle_analytics    -- Should return "Did not find any relation"
--   \di idx_events_member_history     -- Should return "Did not find any relation"
--
-- Verify no orphaned objects:
--   SELECT schemaname, tablename FROM pg_tables WHERE tablename LIKE '%events%';
--   SELECT schemaname, indexname FROM pg_indexes WHERE indexname LIKE '%events%';
