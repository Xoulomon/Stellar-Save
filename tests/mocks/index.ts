/**
 * Shared test mocks entry point.
 *
 * Re-exports all mock factories so consumers can import from a single path:
 *   import { createSorobanRpcMock } from '../../tests/mocks';
 */

export {
  createSorobanRpcMock,
  createFlakySorobanRpcMock,
  createOfflineSorobanRpcMock,
  createSlowSorobanRpcMock,
  createHorizonRpcMock,
} from './soroban-rpc';

export type {
  SorobanRpcMock,
  HorizonRpcMock,
  SorobanRpcMockOptions,
  HorizonRpcMockOptions,
  MockMode,
  SimulatedTransactionResult,
  SentTransactionResult,
  GetTransactionResult,
  AccountRecord,
  LedgerRecord,
  EventsResult,
} from './soroban-rpc';
