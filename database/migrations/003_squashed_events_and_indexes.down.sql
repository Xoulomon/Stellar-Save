-- Rollback Migration: 003_squashed_events_and_indexes.down.sql
-- Rolls back migration 003_squashed_events_and_indexes.sql
-- Issue #2243 — database maintainability improvements
--
-- This rollback script removes all tables and indexes created by the squashed
-- migration. Execute in reverse order: drop indexes first, then tables.
--
-- WARNING: This will DELETE ALL DATA in events and contract_events tables!
-- Only run this on test/development databases or with proper backups.
--
-- Rollback: psql -U <user> -d <dbname> -f database/migrations/003_squashed_events_and_indexes.down.sql

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- DROP INDEXES: contract_events table
-- ─────────────────────────────────────────────────────────────────────────────

DROP INDEX IF EXISTS idx_contract_events_ledger_sequence;
DROP INDEX IF EXISTS idx_contract_events_transaction_hash;
DROP INDEX IF EXISTS idx_contract_events_contract_type_created;

-- ─────────────────────────────────────────────────────────────────────────────
-- DROP INDEXES: events table
-- ─────────────────────────────────────────────────────────────────────────────

DROP INDEX IF EXISTS idx_events_contract_type_created;
DROP INDEX IF EXISTS idx_events_type_created;
DROP INDEX IF EXISTS idx_events_group_cycle;
DROP INDEX IF EXISTS idx_events_ledger_sequence;
DROP INDEX IF EXISTS idx_events_transaction_hash;
DROP INDEX IF EXISTS idx_events_member_history;
DROP INDEX IF EXISTS idx_events_cycle_analytics;

-- ─────────────────────────────────────────────────────────────────────────────
-- DROP TABLES
-- ─────────────────────────────────────────────────────────────────────────────

DROP TABLE IF EXISTS contract_events;
DROP TABLE IF EXISTS events;

COMMIT;

-- ─────────────────────────────────────────────────────────────────────────────
-- VERIFICATION
-- ─────────────────────────────────────────────────────────────────────────────
-- After rollback, verify all objects are removed:
--
-- \dt events           -- Should show "Did not find any relation named 'events'"
-- \dt contract_events  -- Should show "Did not find any relation named 'contract_events'"
-- \di idx_events_*     -- Should show no matching indexes
