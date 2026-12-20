# Testing Guide

> **First time?** See [docs/SETUP.md](../SETUP.md) for full environment setup before running tests.

## Overview

This project uses a comprehensive testing strategy including:
- **Unit tests** for smart contracts (Rust) and frontend (TypeScript)
- **Property-based testing** (fuzzing) for contracts
- **Code coverage** tracking with 85% threshold for contracts and frontend
- **Mutation testing** to verify test suite quality
- **Integration tests** across frontend and backend
- **E2E testing** with Playwright for critical user flows

---

## Running the Full Test Suite Locally

Before opening a PR, run all tests to ensure nothing is broken:

```bash
# Run all tests (contract + frontend)
./scripts/test.sh

# Or run individually:
# Contract tests
cargo test --workspace

# Frontend tests
cd frontend && pnpm test:run

# Frontend with coverage
cd frontend && pnpm test:coverage

# Contract coverage gate
cargo tarpaulin --config tarpaulin.toml
```

---

## Soroban Contract Tests (Rust)

All new public functions must have tests covering:

- The happy path
- Expected error cases (use `assert_eq!(result, Err(ContractError::...))`)
- Edge cases (boundary values, empty inputs, etc.)

**Run contract tests:**

```bash
# All contracts
cargo test --workspace

# Stellar-save contract only
cargo test -p stellar-save

# With stdout output (see println! output)
cargo test -- --nocapture

# Single test
cargo test test_contribute_success

# With backtrace on failure
RUST_BACKTRACE=1 cargo test

# With coverage (requires cargo-tarpaulin)
cargo tarpaulin --config tarpaulin.toml
```

The `tarpaulin` command scopes instrumentation to `contracts/stellar-save` and exits
unsuccessfully when line coverage is below **85%**. The pre-push hook runs this
same command automatically. Install Tarpaulin once with
`cargo install cargo-tarpaulin --locked` if it is not available locally.

**Test structure:**

```rust
#[test]
fn test_contribute_success() {
    let env = Env::default();
    let contract = create_contract(&env);

    // Setup
    let group_id = contract.create_group(1000, 30, 100);
    let member = Address::random(&env);
    contract.join_group(group_id, member.clone(), None);

    // Execute
    let result = contract.contribute(group_id, member.clone(), 1000);

    // Assert
    assert!(result.is_ok());
}

#[test]
fn test_contribute_insufficient_balance() {
    let env = Env::default();
    let contract = create_contract(&env);

    // Setup
    let group_id = contract.create_group(1000, 30, 100);
    let member = Address::random(&env);
    contract.join_group(group_id, member.clone(), None);

    // Execute & Assert
    let result = contract.contribute(group_id, member.clone(), 500);
    assert_eq!(result, Err(ContractError::InsufficientBalance));
}
```

### Contract Coverage Baseline

The latest coverage recorded in [`contracts/coverage-baseline.json`](../contracts/coverage-baseline.json)
is **93.04%** for `stellar-save` (842 of 905 lines). This is the checked-in
baseline, not a fresh measurement from this change.

---

## Mutation Testing (`contracts/stellar-save/src/mutation_tests.rs`)

`mutation_tests.rs` exists for one reason: to **kill mutants** produced by
`cargo-mutants`. It is not a general-purpose test file — every test in it should
fail when a specific, targeted mutation is introduced into the contract source.
Tests that merely re-assert behaviour already covered by the property tests in
`src/test.rs` are duplicates and should be removed rather than kept.

### Running the mutation tool

```bash
# Install once (pinned tool version recommended)
cargo install cargo-mutants --locked

# Run mutation testing against the stellar-save contract only
cd contracts/stellar-save
cargo mutants --file src/lib.rs --file src/mutation_tests.rs

# Emit a machine-readable survivor list for review
cargo mutants --json --output mutants.json
```

`cargo mutants` recompiles the crate once per mutant and runs the test suite;
this is slow by design. Scope it with `--file` / `--in-place` while iterating.

### Recording results

After each run, record the outcome in the PR description (and update this
section when the baseline changes):

| Field | Value |
|-------|-------|
| Tool | `cargo-mutants` |
| Scope | `contracts/stellar-save/src/lib.rs` |
| Mutants generated | _fill from run_ |
| Mutants killed | _fill from run_ |
| Survivors | _fill from run_ |
| Kill rate | _killed / generated_ |
| Expected kill rate | **≥ 90%** |

Survivors are listed in `mutants.out/missed.txt` (or the `--json` output). Each
survivor must either be killed by a new/kept test in `mutation_tests.rs`, or be
explicitly justified as equivalent/unreachable in the PR.

### Pruning policy

- **Keep** a test only if removing it lets at least one mutant survive.
- **Delete** tests whose assertions are already covered by the property tests
  in `src/test.rs` (they add runtime cost without improving the kill rate).
- Re-run `cargo mutants` after pruning and confirm the kill rate did not drop.

---

## Frontend Tests (TypeScript)

Add tests for new utility functions and hooks. Component tests are encouraged.

**Run frontend tests:**

```bash
cd frontend

# Watch mode (development)
pnpm test

# Single run (CI)
pnpm test:run

# With coverage
pnpm test:coverage

# Accessibility checks (jest-axe / vitest-axe)
pnpm test:a11y

# Visual regression tests (Percy page snapshots; needs PERCY_TOKEN)
pnpm test:visual

# Component screenshot baselines (committed PNGs; no Percy token)
pnpm test:visual:components

# After an intentional visual change, regenerate PNG baselines and commit them
pnpm test:visual:components:update

# Mutation testing (Stryker)
pnpm test:mutation
```

**Test structure:**

```typescript
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useContractCall } from './useContractCall';

describe('useContractCall', () => {
  it('should fetch group data successfully', async () => {
    const { result } = renderHook(() => useContractCall('get_group', [123]));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    expect(result.current.data).toBeDefined();
  });

  it('should handle errors gracefully', async () => {
    const { result } = renderHook(() => useContractCall('invalid_method', []));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    expect(result.current.error).toBeDefined();
  });
});
```

**Test files location:**

Test files live alongside source files:

- `src/hooks/useContractCall.ts` → `src/hooks/useContractCall.test.ts`
- `src/components/GroupCard.tsx` → `src/components/GroupCard.test.tsx`

Setup is in `src/test/setup.ts`.

---

## Shared Stellar SDK Mock

A shared manual mock for `@stellar/stellar-sdk` eliminates live network calls and
removes the need for ad-hoc inline mocks in individual test files.

### Why a shared mock?

Without a shared mock, each test file that touches the Stellar SDK would either:
1. Make real HTTP calls to Horizon / Soroban RPC — making tests slow and flaky.
2. Duplicate an inline `vi.mock(…, () => ({ … }))` factory — hard to keep in sync.

The shared mock ensures all unit tests are **offline-first**, **deterministic**, and
**consistent** across the codebase.

### Mock file locations

| Workspace | File | Test framework |
|-----------|------|----------------|
| Frontend  | `frontend/src/__mocks__/@stellar/stellar-sdk.ts` | Vitest (`vi.fn`) |
| Backend   | `backend/src/__mocks__/@stellar/stellar-sdk.ts`  | Jest (`jest.fn`) |

Both mocks mirror the same `@stellar/stellar-sdk` API surface:
- `Keypair` (static factories + instance methods)
- `Networks` (passphrase constants)
- `Asset` (native + custom)
- `TransactionBuilder` (builder pattern)
- `Operation` (payment, changeTrust, setOptions, …)
- `Contract` / `Address`
- `Horizon.Server` (loadAccount, submitTransaction, payments, transactions)
- `SorobanRpc.Server` / `rpc.Server` (getAccount, simulateTransaction, sendTransaction, …)
- Helper functions: `nativeToScVal`, `scValToNative`, `xdr`

### Using the shared mock (frontend — Vitest)

Add a single `vi.mock()` call at the top of your test file; Vitest picks up the
shared mock automatically — no factory argument needed.

```typescript
// src/hooks/__tests__/useSomething.test.ts
import { vi, describe, it, expect } from 'vitest';

// This one line activates the shared mock.
// See frontend/src/__mocks__/@stellar/stellar-sdk.ts for the full stub surface.
vi.mock('@stellar/stellar-sdk');

describe('useSomething', () => {
  it('fetches balance without hitting the network', async () => {
    // All Horizon.Server / SorobanRpc.Server methods return pre-configured
    // stubs. No real RPC endpoint is called.
    const { Horizon } = await import('@stellar/stellar-sdk');
    const server = new Horizon.Server('https://horizon-testnet.stellar.org');
    expect(server.loadAccount).toBeDefined();
  });
});
```

**Overriding a specific stub per test:**

```typescript
vi.mock('@stellar/stellar-sdk');

it('handles loadAccount failure', async () => {
  const { Horizon } = await import('@stellar/stellar-sdk');
  (Horizon.Server as ReturnType<typeof vi.fn>).mockImplementationOnce(() => ({
    loadAccount: vi.fn().mockRejectedValueOnce(new Error('network error')),
  }));
  // … test body
});
```

**Using the helper factories:**

```typescript
import { makeMockHorizonServer, FAKE_ACCOUNT_ID } from
  '../__mocks__/@stellar/stellar-sdk';

const server = makeMockHorizonServer();
server.loadAccount.mockResolvedValueOnce({
  id: FAKE_ACCOUNT_ID,
  balances: [{ asset_type: 'native', balance: '50.0000000' }],
  sequence: '1',
});
```

---

## Snapshot Tests

The repository keeps two kinds of committed snapshots:

| Suite                     | Location                                     | Written by                         |
| ------------------------- | -------------------------------------------- | ---------------------------------- |
| Frontend (Vitest)         | `frontend/src/test/__snapshots__/*.snap`     | `toMatchSnapshot()`                |
| Smart contracts (Soroban) | `contracts/<crate>/test_snapshots/**/*.json` | every test that creates an `Env`   |

Snapshots are only useful if a human reads every change to them. Rules:

- **Never run `-u` / `--update` blindly.** Update snapshots only for the tests
  your change intentionally affects, e.g.
  `cd frontend && pnpm vitest run src/test/GroupDetailPage.snapshot.test.tsx -u`.
- **Explain every snapshot change in the PR description** — which snapshot
  changed and why the new output is correct. Reviewers must reject PRs whose
  snapshot diffs are unexplained.
- **Delete obsolete snapshots in the same PR** that removes or renames a test.
  - Frontend: Vitest prints `obsolete` entries in its summary; remove them with
    `pnpm vitest run -u` scoped to the affected file, then review the diff.
  - Contracts: Soroban does not prune `test_snapshots/` — delete the JSON
    files whose module path / test name no longer exists.
- **Keep snapshots small** — snapshot the component under test, not the whole
  page tree, so diffs stay reviewable.

---

## General Testing Rules

- ✅ Do not reduce overall test coverage — PRs that delete tests without replacement will be rejected
- ✅ If you find a bug, write a failing test that reproduces it before fixing it
- ✅ CI must be green before requesting review
- ✅ Aim for >85% code coverage on new code
- ✅ Test both success and failure paths
- ✅ Use descriptive test names: `test_contribute_with_insufficient_balance` not `test_1`

---

## CI/CD Pipeline

All tests run automatically on:

- **Pull requests** — must pass before merge
- **Push to main** — must pass before deployment
- **Scheduled** — nightly runs for extended test suites

View CI status in GitHub Actions tab.
