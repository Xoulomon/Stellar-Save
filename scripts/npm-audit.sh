#!/usr/bin/env bash
# npm-audit.sh — Run pnpm audit across all workspaces locally.
#
# Scans every pnpm workspace (root, frontend, backend, packages/*) for
# vulnerable Node.js dependencies and exits non-zero on any HIGH or CRITICAL
# finding. Mirrors the npm-audit step in .github/workflows/dependency-scan.yml.
#
# Usage:
#   ./scripts/npm-audit.sh              # Audit all workspaces
#   ./scripts/npm-audit.sh --json       # Emit JSON report to pnpm-audit.json
#   ./scripts/npm-audit.sh --help       # Show this help
#
# Triage guide (see docs/npm-dependency-audit.md):
#   - CRITICAL / HIGH  → fix or document accepted risk before merging
#   - MODERATE / LOW   → track; no immediate block
#
# See also: docs/npm-dependency-audit.md, docs/dependency-update-policy.md

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

RED='\033[0;31m'
GREEN='\033[0;32m'
BOLD='\033[1m'
NC='\033[0m'

pass() { echo -e "${GREEN}✔${NC}  $*"; }
fail() { echo -e "${RED}✖${NC}  $*"; }
header() { echo -e "\n${BOLD}── $* ──${NC}"; }

JSON_OUTPUT=false
REPORT_FILE="$REPO_ROOT/pnpm-audit.json"

for arg in "$@"; do
  case "$arg" in
    --json)   JSON_OUTPUT=true ;;
    --help|-h)
      grep '^#' "$0" | sed 's/^# \?//'
      exit 0
      ;;
  esac
done

if ! command -v pnpm &>/dev/null; then
  fail "pnpm not found. Install it via: npm install -g pnpm"
  exit 1
fi

echo -e "${BOLD}Stellar-Save — pnpm audit (all workspaces)${NC}"
echo "Repo: $REPO_ROOT"

FAILED=0

header "pnpm audit — workspace root (all workspaces)"

if $JSON_OUTPUT; then
  pnpm audit --audit-level=high --json > "$REPORT_FILE" 2>&1 && EXIT_CODE=$? || EXIT_CODE=$?
  echo "  JSON report written to $REPORT_FILE"
else
  pnpm audit --audit-level=high 2>&1 && EXIT_CODE=$? || EXIT_CODE=$?
fi

if [ "$EXIT_CODE" -eq 0 ]; then
  pass "No HIGH/CRITICAL npm vulnerabilities found."
else
  fail "HIGH or CRITICAL npm vulnerabilities detected."
  echo ""
  echo "  Fix options:"
  echo "    pnpm audit fix                       # auto-fix where possible"
  echo "    Edit pnpm.overrides in package.json  # range-scoped override"
  echo "    See docs/npm-dependency-audit.md     # accepted-risk register"
  FAILED=1
fi

echo ""
if [ "$FAILED" -eq 0 ]; then
  pass "pnpm audit passed. No HIGH/CRITICAL findings."
  exit 0
else
  fail "pnpm audit found HIGH/CRITICAL vulnerabilities. Fix before merging."
  exit 1
fi
