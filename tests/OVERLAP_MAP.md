# Test Overlap Map

**Issue:** #2275 — Remove redundant tests duplicating unit coverage

This document maps every duplicate or near-duplicate test pair found in the
`tests/` and `backend/src/tests/` directories. For each pair the canonical
home is identified and the redundant file is marked for deletion.

---

## 1. Logger tests

| File | Coverage | Status |
|---|---|---|
| `backend/src/logger.test.ts` | Structured JSON output, log levels, Error serialisation, `createLogger`, `LogLevel` enum | **Keep — canonical unit suite** |
| `backend/src/tests/logger.test.ts` | Only smoke-tests that methods exist, that `winstonLogger.defaultMeta` is set, and that calls don't throw | **Delete — subset of the above** |
| `backend/src/tests/logger_structured.test.ts` | Covers `winstonLogger` via a `Writable` stream, sensitive-data redaction | **Keep — tests distinct surface (`errFields`, redaction) not in the canonical file** |

**Deleted:** `backend/src/tests/logger.test.ts`

---

## 2. ContractEventIndexer tests

| File | Coverage | Status |
|---|---|---|
| `backend/src/contract_event_indexer.test.ts` | Tests a stub `indexEvent / getEvents / reset` API that does not exist on the real class (wrong interface) | **Delete — tests a phantom API; replaced by expanded suite below** |
| `backend/src/tests/indexer.test.ts` | Only checks that the class exists and that `start / stop / getEvents` are functions | **Delete — purely structural checks superseded by the expanded suite** |

Both files are replaced by the new `backend/src/tests/contract_event_indexer_expanded.test.ts`
(see §Task 4).

---

## 3. IPFS client retry tests

| File | Coverage | Status |
|---|---|---|
| `backend/src/ipfs/client.test.ts` | Retry logic, exponential backoff, `maxDelayMs`, pinAdd, pinRm, cat, configuration defaults | **Delete — depends on `global.fetch` already being a mock (Jest environment not wired); covered by the file below** |
| `backend/src/tests/ipfs_client_retry.test.ts` | Same retry behaviour but sets up `global.fetch` explicitly, adds `maxRetries=0`, non-Error rejection, non-2xx API error | **Keep — canonical suite with correct mock setup** |

**Deleted:** `backend/src/ipfs/client.test.ts`

---

## 4. Factory files (`tests/factories/`)

| File | Issue |
|---|---|
| `tests/factories/index.ts` | Exports `createUser` / `createGroup` with `role: 'admin' | 'member'` |
| `tests/factories/users.ts` | Exports `buildUser` / `buildGroup` with an extra `'guest'` role and duplicate `TestGroup` interface |
| `tests/factories/groups.ts` | Exports its own `buildGroup` with a different `TestGroup` interface (`Date` vs `string` fields) |

Three files define overlapping factory shapes. `users.ts` is consolidated into
`index.ts` and `groups.ts` is merged into `index.ts`. Both source files are
deleted; `index.ts` becomes the single authoritative factory module.

**Deleted:** `tests/factories/users.ts`, `tests/factories/groups.ts`

---

## 5. Validation tests

| File | Coverage | Status |
|---|---|---|
| `backend/src/tests/validation.test.ts` | Tests `validateBody` / `validateQuery` from `lib/validation` with Zod schemas | **Keep — different module** |
| `backend/src/middleware/validation.test.ts` | Tests `ValidationMiddleware` from `middleware/validation` | **Keep — different module** |

No duplication — both kept.

---

## 6. KeeperJob vs KeeperHandler

| File | Coverage | Status |
|---|---|---|
| `backend/src/tests/keeper.test.ts` | Tests `KeeperJob.runOnce` with dead-letter logic | **Keep — tests `KeeperJob` orchestrator** |
| `backend/src/jobs/handlers/keeper.handler.test.ts` | Tests `KeeperHandler.execute` (a different class) | **Keep — tests a different class** |

No duplication — both kept.

---

## Summary

| Action | Files |
|---|---|
| **Deleted (redundant)** | `backend/src/tests/logger.test.ts` |
| **Deleted (wrong interface / structural-only)** | `backend/src/contract_event_indexer.test.ts`, `backend/src/tests/indexer.test.ts` |
| **Deleted (duplicate coverage, wrong mock setup)** | `backend/src/ipfs/client.test.ts` |
| **Deleted (factory consolidation)** | `tests/factories/users.ts`, `tests/factories/groups.ts` |
| **New** | `tests/factories/index.ts` (consolidated, typed) |
| **New** | `tests/factories/contributions.ts` |
| **New** | `tests/mocks/soroban-rpc.ts` |
| **New** | `backend/src/tests/contract_event_indexer_expanded.test.ts` |
