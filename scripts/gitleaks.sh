#!/usr/bin/env bash
# gitleaks.sh — Run gitleaks secret detection locally.
#
# Scans the entire repository history (detect) or only staged changes (protect).
# Used as a local developer tool. The CI equivalent is .github/workflows/secret-scan.yml.
#
# Usage:
#   ./scripts/gitleaks.sh               # Scan full repository history
#   ./scripts/gitleaks.sh --staged      # Scan only staged changes (pre-commit mode)
#   ./scripts/gitleaks.sh --help        # Show this help
#
# Install gitleaks (see docs/secret-scanning.md):
#   macOS:   brew install gitleaks
#   Linux:   https://github.com/gitleaks/gitleaks/releases
#   Windows: scoop install gitleaks
#   Go:      go install github.com/gitleaks/gitleaks/v8@latest

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

RED='\033[0;31m'
GREEN='\033[0;32m'
BOLD='\033[1m'
NC='\033[0m'

pass() { echo -e "${GREEN}✔${NC}  $*"; }
fail() { echo -e "${RED}✖${NC}  $*"; }

STAGED=false

for arg in "$@"; do
  case "$arg" in
    --staged)  STAGED=true ;;
    --help|-h)
      grep '^#' "$0" | sed 's/^# \?//'
      exit 0
      ;;
  esac
done

if ! command -v gitleaks &>/dev/null; then
  fail "gitleaks not found. See docs/secret-scanning.md for installation instructions."
  exit 1
fi

echo -e "${BOLD}Stellar-Save — gitleaks secret scan${NC}"
echo "Repo: $REPO_ROOT"
echo ""

if $STAGED; then
  echo "Mode: staged changes only"
  gitleaks protect \
    --staged \
    --config "$REPO_ROOT/.gitleaks.toml" \
    --redact \
    --no-banner \
    --source "$REPO_ROOT"
else
  echo "Mode: full repository history"
  gitleaks detect \
    --config "$REPO_ROOT/.gitleaks.toml" \
    --redact \
    --no-banner \
    --source "$REPO_ROOT"
fi

EXIT_CODE=$?

echo ""
if [ "$EXIT_CODE" -eq 0 ]; then
  pass "No secrets detected."
else
  fail "Secrets detected. Rotate any exposed credentials immediately."
  fail "See docs/secret-scanning.md for remediation steps."
  exit 1
fi
