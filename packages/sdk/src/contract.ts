/**
 * Contract function names, kept in sync with contracts/stellar-save/src/lib.rs.
 *
 * @internal Not part of the public API (not re-exported from index.ts). Kept
 * only so `pnpm check:abi` (src/abi-drift.test.ts) can detect ABI drift.
 */
import { CONTRACT_FUNCTIONS } from './generated/contractBindings';

export { CONTRACT_FUNCTIONS };
export type { ContractMethod } from './generated/contractBindings';

export const CONTRACT_ERROR_MESSAGES: Readonly<Record<number, string>> = {
  1001: 'Group not found.',
  1002: 'Group is full.',
  1003: 'Invalid group state for this operation.',
  2001: 'Address is already a member of this group.',
  2002: 'Address is not a member of this group.',
  2003: 'Unauthorized: you do not have permission for this action.',
  3001: 'Invalid contribution amount.',
  3002: 'You have already contributed this cycle.',
  3003: 'Cycle is not yet complete.',
  3004: 'Contribution record not found.',
  4001: 'Payout failed.',
  4002: 'Payout has already been processed for this cycle.',
  4003: 'Invalid payout recipient.',
  9001: 'Internal contract error.',
  9002: 'Contract data corruption detected.',
  9003: 'Counter overflow.',
  9004: 'Contract is paused.',
  9005: 'Rate limit exceeded. Please wait before trying again.',
} as const;

export class ContractError extends Error {
  public readonly code: number | null;

  constructor(code: number | null, message: string) {
    super(message);
    this.name = 'ContractError';
    this.code = code;
  }
}

/** Parse a raw Soroban invocation error into a typed ContractError. */
export function parseContractError(err: unknown): ContractError {
  if (err instanceof ContractError) return err;

  if (err && typeof err === 'object') {
    const e = err as Record<string, unknown>;
    const msg =
      typeof e['error'] === 'string' ? e['error'] :
      typeof e['message'] === 'string' ? e['message'] : null;

    if (msg) {
      const match = msg.match(/Error\(Contract, #(\d+)\)/);
      if (match) {
        // noUncheckedIndexedAccess: match[1] is always a string when the regex matched
        const code = parseInt(match[1] ?? '0', 10);
        return new ContractError(code, CONTRACT_ERROR_MESSAGES[code] ?? `Contract error #${code}`);
      }
      return new ContractError(null, msg);
    }
  }

  return new ContractError(null, String(err));
}
