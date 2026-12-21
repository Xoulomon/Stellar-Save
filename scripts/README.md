# Development & Deployment Scripts

Helper scripts for building, testing, auditing, and deploying smart contracts across environments.

## Prerequisites

- **Rust Toolchain**: `1.81.0` (pinned via `rust-toolchain.toml`)
- **WASM Target**: `wasm32-unknown-unknown` (`rustup target add wasm32-unknown-unknown`)
- **Stellar CLI**: Installed and available in PATH (`cargo install --locked stellar-cli`)
- **Node.js & npm**: Node.js 18+ for test suite and root hooks

## Available Scripts

### `build.sh`
Compiles all Soroban smart contracts in the workspace for the `wasm32-unknown-unknown` target in release mode.

```bash
./scripts/build.sh
```

### `test.sh`
Executes the comprehensive repository test suite covering contract tests (`cargo test`) and frontend tests (`npm test`).

```bash
./scripts/test.sh
```

### `deploy_testnet.sh`
Deploys compiled WASM smart contract binaries to the Stellar Testnet.

```bash
# Configure testnet identity (one-time)
stellar keys generate deployer --network testnet

# Run deployment script
./scripts/deploy_testnet.sh
```

**Environment Overrides:**
- `STELLAR_NETWORK`: Network identifier (default: `testnet`).
- `STELLAR_RPC_URL`: Soroban RPC endpoint (default: `https://soroban-testnet.stellar.org`).

### `deploy_mainnet.sh`
Deploys compiled smart contracts to Stellar Mainnet with interactive safety confirmation prompts.

```bash
./scripts/deploy_mainnet.sh
```

**Environment Overrides:**
- `STELLAR_NETWORK`: Network identifier (default: `mainnet`).
- `STELLAR_RPC_URL`: Mainnet Soroban RPC endpoint.

### `pre-push-audit.sh`
Performs vulnerability audits on Rust (`cargo audit`) and Node (`npm audit`) dependencies prior to code pushes.

```bash
./scripts/pre-push-audit.sh
```

### `gitleaks.sh`
Scans the repository for leaked secrets using [gitleaks](https://github.com/gitleaks/gitleaks). Runs against full history by default, or staged changes only with `--staged`.

```bash
./scripts/gitleaks.sh               # full history scan
./scripts/gitleaks.sh --staged      # staged changes only
```

See [docs/secret-scanning.md](../docs/secret-scanning.md) for installation instructions.

### `npm-audit.sh`
Runs `pnpm audit --audit-level=high` across all workspaces and exits non-zero on any HIGH or CRITICAL finding.

```bash
./scripts/npm-audit.sh
./scripts/npm-audit.sh --json       # write JSON report to pnpm-audit.json
```

See [docs/npm-dependency-audit.md](../docs/npm-dependency-audit.md) for the triage policy and accepted-risk register.

## Other Scripts

The table below lists every remaining script in this directory. Each script's header comment has the full usage and environment variables.

| Script | Purpose |
|--------|---------|
| `benchmark_regression.sh` | Performance regression gate for Soroban contract calls. Compares against `benchmark_baseline.json`. |
| `bg_deploy.sh` | Deploys the frontend build to the inactive blue/green slot. |
| `bg_health_check.sh` | Runs health checks against a blue/green slot before or after a switch. |
| `bg_switch.sh` | Atomically switches live traffic to `TARGET_SLOT` and updates `deployment-records/frontend-active.json`. |
| `bg_rollback.sh` | Rolls back to the previous blue/green slot by switching the live pointer. |
| `build_reproducible.sh` | Produces a bit-for-bit reproducible WASM build using a pinned Rust Docker image. |
| `canary_deploy.sh` | Deploys a new contract version as a canary next to the stable contract. |
| `canary_monitor.sh` | Checks canary error rate against thresholds. Exits non-zero when a rollback is needed. |
| `canary_promote.sh` | Steps canary traffic weights toward 100%, running a health check at each step. |
| `canary_rollback.sh` | Sets canary traffic to 0 and restores the stable contract as the only active contract. |
| `canary_smoke_test.sh` | Smoke-test suite that gates canary promotion (contracts, backend API, frontend). |
| `canary_traffic.sh` | Prints the contract ID to use for a request, based on the configured canary weight. |
| `cargo-audit.sh` | Runs `cargo audit --deny warnings` against the contracts workspace. |
| `check-tags.sh` | Verifies Terraform-managed resources carry the required cost-allocation tags. |
| `check_contract_size.sh` | Measures WASM size against the Soroban 100 KB limit and tracks size trends. |
| `cost_optimization.sh` | Analyses CI/CD patterns and prints advisory cost-saving recommendations. Always exits 0. |
| `dr_recover.sh` | Automated disaster recovery entry point. |
| `env-config.sh` | Manages environment-specific settings for deployments. |
| `fuzz_report.sh` | Parses `cargo test` output and writes a Markdown fuzzing report (used by `fuzzing.yml`). |
| `generate-api-reference.ts` | Generates `docs/api/README.md` from `backend/openapi.yaml`. |
| `migrate.sh` | CLI wrapper for on-chain schema migrations. |
| `pre_deploy_check.sh` | Pre-deployment validation gate. Exits non-zero on any failure. |
| `rollback.sh` | Re-deploys a previous WASM from a GitHub Actions artifact (manual `workflow_dispatch`). |
| `seed.sh` | Runs Prisma migrations and inserts test data once the stack is healthy. |
| `size_check_ci.sh` | Lightweight CI size gate for the contract. |
| `smoke_test.sh` | Runs the repository smoke tests. |
| `smoke_test_post_deploy.sh` | Post-deployment smoke tests against the live network (create group, join, contribute). |
| `ssl_rotation_drill.sh` | SSL certificate rotation drill (used by `ssl-rotation-drill.yml`). |
| `test-multi-environment-deployment.sh` | Validates deployment workflows and environment configurations. |
| `verify_contract.sh` | Post-deployment check that the on-chain WASM hash matches the build artifact. |
| `verify_reproducible_build.sh` | Full reproducible-build verification pipeline. |
| `wasm_size_budget.sh` | Single source of truth for the WASM size budget. |

The `synthetic/` directory holds the synthetic-monitoring check (`index.js`, `check-api-health.mjs`), run by `.github/workflows/synthetic-monitoring.yml`.
