# Testing

This document has been consolidated. See [docs/testing.md](docs/testing.md) for the full testing guide.

## Quick Reference

- **Full test suite**: `./scripts/test.sh`
- **Contract tests**: `cargo test --workspace`
- **Contract coverage**: `cargo tarpaulin --config tarpaulin.toml`
- **Frontend tests**: `cd frontend && pnpm test:run`
- **Mutation testing**: See [docs/testing.md#mutation-testing](docs/testing.md#mutation-testing)

For detailed testing instructions including setup, mocking, snapshots, and CI/CD, see [docs/testing.md](docs/testing.md).