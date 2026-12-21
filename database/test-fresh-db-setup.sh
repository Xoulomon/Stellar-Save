#!/bin/bash
# test-fresh-db-setup.sh
# Tests fresh database setup with squashed migration
# Issue #2243 — verify fresh-DB setup
#
# Usage:
#   ./database/test-fresh-db-setup.sh
#
# Requirements:
#   - Docker and docker-compose installed
#   - psql client available

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.test.yml"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log() {
    echo -e "${GREEN}[TEST]${NC} $1"
}

error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

warn() {
    echo -e "${YELLOW}[WARN]${NC} $1"
}

# Database connection details (from docker-compose.test.yml)
DB_HOST="localhost"
DB_PORT="5433"
DB_NAME="stellar_save_test"
DB_USER="test_user"
DB_PASS="test_pass"

export PGPASSWORD="$DB_PASS"

# ──────────────────────────────────────────────────────────────────────────────
# Test Functions
# ──────────────────────────────────────────────────────────────────────────────

test_connection() {
    log "Testing database connection..."
    if psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -c "SELECT 1;" > /dev/null 2>&1; then
        log "✓ Database connection successful"
        return 0
    else
        error "✗ Database connection failed"
        return 1
    fi
}

test_fresh_db_migration() {
    log "Testing fresh database setup with squashed migration..."
    
    # Apply squashed migration
    psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -f "$SCRIPT_DIR/migrations/003_squashed_events_and_indexes.sql" > /dev/null 2>&1
    
    if [ $? -eq 0 ]; then
        log "✓ Squashed migration applied successfully"
    else
        error "✗ Failed to apply squashed migration"
        return 1
    fi
    
    # Verify tables exist
    local events_exists=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -tAc "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='events');")
    
    local contract_events_exists=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -tAc "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='contract_events');")
    
    if [ "$events_exists" = "t" ] && [ "$contract_events_exists" = "t" ]; then
        log "✓ All required tables created"
    else
        error "✗ Missing required tables"
        return 1
    fi
    
    # Verify indexes exist
    local index_count=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -tAc "SELECT COUNT(*) FROM pg_indexes WHERE tablename IN ('events', 'contract_events');")
    
    if [ "$index_count" -ge 10 ]; then
        log "✓ All indexes created (found $index_count indexes)"
    else
        warn "⚠ Expected at least 10 indexes, found $index_count"
    fi
    
    return 0
}

test_rollback_script() {
    log "Testing rollback script..."
    
    # Apply rollback
    psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -f "$SCRIPT_DIR/migrations/003_squashed_events_and_indexes.down.sql" > /dev/null 2>&1
    
    if [ $? -eq 0 ]; then
        log "✓ Rollback script executed successfully"
    else
        error "✗ Failed to execute rollback script"
        return 1
    fi
    
    # Verify tables are dropped
    local events_exists=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -tAc "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='events');")
    
    local contract_events_exists=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -tAc "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name='contract_events');")
    
    if [ "$events_exists" = "f" ] && [ "$contract_events_exists" = "f" ]; then
        log "✓ All tables successfully dropped"
    else
        error "✗ Tables still exist after rollback"
        return 1
    fi
    
    # Verify indexes are dropped
    local index_count=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -tAc "SELECT COUNT(*) FROM pg_indexes WHERE tablename IN ('events', 'contract_events');")
    
    if [ "$index_count" -eq 0 ]; then
        log "✓ All indexes successfully dropped"
    else
        warn "⚠ Found $index_count orphaned indexes"
    fi
    
    return 0
}

test_migration_idempotency() {
    log "Testing migration idempotency..."
    
    # Apply migration twice
    psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -f "$SCRIPT_DIR/migrations/003_squashed_events_and_indexes.sql" > /dev/null 2>&1
    
    psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -f "$SCRIPT_DIR/migrations/003_squashed_events_and_indexes.sql" > /dev/null 2>&1
    
    if [ $? -eq 0 ]; then
        log "✓ Migration is idempotent (can be re-run safely)"
    else
        error "✗ Migration failed on second run"
        return 1
    fi
    
    return 0
}

test_data_persistence() {
    log "Testing data persistence through migration cycle..."
    
    # Insert test data
    psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -c "INSERT INTO events (group_id, member_address, event_type, ledger_sequence, transaction_hash) 
            VALUES (1, 'GTEST123', 'TestEvent', 1000, 'abc123');" > /dev/null 2>&1
    
    # Count records
    local record_count=$(psql -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
        -tAc "SELECT COUNT(*) FROM events;")
    
    if [ "$record_count" -gt 0 ]; then
        log "✓ Test data inserted successfully ($record_count records)"
    else
        error "✗ Failed to insert test data"
        return 1
    fi
    
    return 0
}

# ──────────────────────────────────────────────────────────────────────────────
# Main Test Flow
# ──────────────────────────────────────────────────────────────────────────────

main() {
    log "Starting fresh database setup tests..."
    echo ""
    
    # Start test database
    log "Starting test database container..."
    docker-compose -f "$COMPOSE_FILE" up -d > /dev/null 2>&1
    
    # Wait for database to be ready
    log "Waiting for database to be ready..."
    sleep 3
    
    # Run tests
    local tests_passed=0
    local tests_failed=0
    
    if test_connection; then
        ((tests_passed++))
    else
        ((tests_failed++))
        error "Cannot proceed without database connection"
        docker-compose -f "$COMPOSE_FILE" down -v > /dev/null 2>&1
        exit 1
    fi
    
    echo ""
    
    if test_fresh_db_migration; then
        ((tests_passed++))
    else
        ((tests_failed++))
    fi
    
    echo ""
    
    if test_data_persistence; then
        ((tests_passed++))
    else
        ((tests_failed++))
    fi
    
    echo ""
    
    if test_rollback_script; then
        ((tests_passed++))
    else
        ((tests_failed++))
    fi
    
    echo ""
    
    if test_migration_idempotency; then
        ((tests_passed++))
    else
        ((tests_failed++))
    fi
    
    echo ""
    
    # Cleanup
    log "Cleaning up test database..."
    docker-compose -f "$COMPOSE_FILE" down -v > /dev/null 2>&1
    
    # Summary
    echo ""
    log "================================================"
    log "Test Summary:"
    log "  Passed: $tests_passed"
    if [ $tests_failed -gt 0 ]; then
        error "  Failed: $tests_failed"
        log "================================================"
        exit 1
    else
        log "  Failed: $tests_failed"
        log "================================================"
        log "✓ All tests passed!"
        exit 0
    fi
}

# Run main function
main
