# Testing

This document has been consolidated. See [docs/testing.md](docs/testing.md) for the full testing guide.

## Quick Reference

- **Full test suite**: `./scripts/test.sh`
- **Contract tests**: `cargo test --workspace`
- **Contract coverage**: `cargo tarpaulin --config tarpaulin.toml`
- **Frontend tests**: `cd frontend && pnpm test:run`
- **Mutation testing**: See [docs/testing.md#mutation-testing](docs/testing.md#mutation-testing)

For detailed testing instructions including setup, mocking, snapshots, and CI/CD, see [docs/testing.md](docs/testing.md).
## Coverage reporting (standardized)

Single coverage command per package (aligns with `codecov.yml` flags and 85% gate):

| Package | Command | Notes |
|---|---|---|
| backend | `cd backend && npm run test:coverage` | Jest + lcov (`backend/coverage/lcov.info`); global/patch gate 85% in `codecov.yml` |
| frontend | `cd frontend && npm run test:coverage` | Vitest + v8/lcov (`frontend/coverage/lcov.info`); 85% threshold |
| shared-utils | `cd packages/shared-utils && npm run test:coverage` | Vitest + v8/lcov; 90%+ |
| contracts/stellar-save | `cd contracts/stellar-save && cargo tarpaulin --config tarpaulin.toml` | Rust line coverage; `fail-under = 85%` (root `tarpaulin.toml` also pinned to 85%) |

CI uploads per-flag reports via `.github/workflows/coverage.yml`. Thresholds are enforced in `codecov.yml` (project/patch) and per-package configs (`backend/jest.config.js`, `frontend/vite.config.ts`, `contracts/stellar-save/tarpaulin.toml`). When touching code, add/extend tests to keep touched-module coverage >= 85%.
