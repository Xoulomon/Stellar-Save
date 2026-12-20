import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import {
  CONTRACT_ERROR_MESSAGES,
  CONTRACT_FUNCTIONS,
  ContractError,
  parseContractError,
} from './contract';

import {
  formatAddress,
  formatAmount,
  formatDate,
  formatDistanceToNow,
  formatStroops,
  isValidStellarAddress,
  validateAddress,
  type FormatAddressOptions,
  type FormatAmountOptions,
  type FormatDateOptions,
  type GroupStatus,
  type MemberStatus,
  type PaginationMeta,
  type PayoutStatus,
  type Transaction,
  type TransactionType,
  type ValidateAddressResult,
} from './index';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function crc16Xmodem(data: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < data.length; i++) {
    crc ^= (data[i] ?? 0) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc;
}

function base32Encode(bytes: Uint8Array): string {
  let bits = '';
  for (const byte of bytes) {
    bits += byte.toString(2).padStart(8, '0');
  }
  let out = '';
  for (let i = 0; i < bits.length; i += 5) {
    out += BASE32_ALPHABET[parseInt(bits.slice(i, i + 5), 2)] ?? '';
  }
  return out;
}

/** Build a synthetic 56-char G-address matching validateAddress's StrKey/CRC16 check. */
function makeValidAddress(seedByte: number, versionByte = 6 << 3): string {
  const payload = new Uint8Array(33);
  payload[0] = versionByte;
  for (let i = 1; i < 33; i++) {
    payload[i] = (seedByte + i * 17) & 0xff;
  }
  const crc = crc16Xmodem(payload);
  const full = new Uint8Array(35);
  full.set(payload, 0);
  full[33] = (crc >> 8) & 0xff;
  full[34] = crc & 0xff;
  return base32Encode(full);
}

describe('@stellar-save/sdk public API', () => {
  describe('formatStroops', () => {
    it('converts bigint and number stroops into formatted XLM amounts', () => {
      expect(formatStroops(10_000_000n)).toBe('1 XLM');
      expect(formatStroops(123_456_789n)).toBe('12.35 XLM');
      expect(formatStroops(0)).toBe('0 XLM');
      expect(formatStroops(25_500_000)).toBe('2.55 XLM');
    });

    it('forwards FormatAmountOptions overrides', () => {
      expect(formatStroops(12_345_678n, { decimals: 4, symbol: 'USDC' })).toBe('1.2346 USDC');
      expect(formatStroops(50_000_000n, { showSymbol: false })).toBe('5');
    });
  });

  describe('validateAddress and isValidStellarAddress', () => {
    const validAddress = makeValidAddress(42);

    it('accepts a valid 56-char G-address with valid CRC16 checksum', () => {
      expect(validateAddress(validAddress)).toEqual({ valid: true });
      expect(isValidStellarAddress(validAddress)).toBe(true);
    });

    it('trims surrounding whitespace before validating', () => {
      expect(validateAddress(`  ${validAddress}\n`)).toEqual({ valid: true });
      expect(isValidStellarAddress(` ${validAddress} `)).toBe(true);
    });

    it('rejects non-string inputs', () => {
      expect(validateAddress(null as unknown as string)).toEqual({
        valid: false,
        error: 'Address must be a string',
      });
      expect(isValidStellarAddress(123 as unknown as string)).toBe(false);
    });

    it('rejects wrong length or non-G prefix', () => {
      expect(validateAddress('short')).toEqual({
        valid: false,
        error: 'Must be 56 chars starting with G',
      });
      const secretPrefix = `S${validAddress.slice(1)}`;
      expect(validateAddress(secretPrefix)).toEqual({
        valid: false,
        error: 'Must be 56 chars starting with G',
      });
    });

    it('rejects invalid base32 characters', () => {
      const invalidBase32 = `G${'0'.repeat(55)}`;
      expect(validateAddress(invalidBase32)).toEqual({
        valid: false,
        error: 'Invalid base32 characters',
      });
    });

    it('rejects an invalid version byte even when the string starts with G', () => {
      // 'G' is 6 in base32 (00110). Putting high bit of next char as 1 gives version byte 0b00110_1xx = 52 != 48.
      const wrongVersion = makeValidAddress(1, (6 << 3) | 0b100);
      expect(wrongVersion.startsWith('G')).toBe(true);
      expect(validateAddress(wrongVersion)).toEqual({
        valid: false,
        error: 'Invalid version byte',
      });
    });

    it('rejects a corrupted checksum', () => {
      const lastChar = validAddress.at(-1);
      const tampered = `${validAddress.slice(0, -1)}${lastChar === 'A' ? 'B' : 'A'}`;
      expect(validateAddress(tampered)).toEqual({
        valid: false,
        error: 'Checksum mismatch',
      });
      expect(isValidStellarAddress(tampered)).toBe(false);
    });
  });

  describe('formatDistanceToNow', () => {
    const FIXED_NOW = new Date('2026-06-15T12:00:00.000Z');

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(FIXED_NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('formats sub-5-second differences as just now', () => {
      expect(formatDistanceToNow(new Date(FIXED_NOW.getTime() - 2_000))).toBe('just now');
      expect(formatDistanceToNow(FIXED_NOW.getTime())).toBe('just now');
    });

    it('formats seconds, minutes, hours, days, months, and years with singular/plural grammar', () => {
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 10_000)).toBe('10 seconds ago');
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 60_000)).toBe('1 minute ago');
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 5 * 60_000)).toBe('5 minutes ago');
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 3_600_000)).toBe('1 hour ago');
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 4 * 3_600_000)).toBe('4 hours ago');
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 86_400_000)).toBe('1 day ago');
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 7 * 86_400_000)).toBe('7 days ago');
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 35 * 86_400_000)).toBe('1 month ago');
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 95 * 86_400_000)).toBe('3 months ago');
      expect(formatDistanceToNow(FIXED_NOW.getTime() - 370 * 86_400_000)).toBe('1 year ago');
      expect(formatDistanceToNow('2024-01-01T00:00:00.000Z')).toBe('2 years ago');
    });
  });

  describe('re-exported shared-utils formatters', () => {
    it('re-exports formatAmount, formatDate, and formatAddress consistently', () => {
      expect(formatAmount(42.5)).toBe('42.5 XLM');
      expect(formatDate('2026-01-15T12:00:00.000Z', { mode: 'absolute' })).toMatch(/Jan 15, 2026/);
      expect(formatAddress('GAAZI4TCR3TY5OJHCTJC2A4QSY5MGZTPVAJFO3T55V3L7RPLM3U6VJ6Q')).toBe(
        'GAAZI4...VJ6Q'
      );
    });
  });

  describe('contract helpers', () => {
    it('constructs ContractError with code and name', () => {
      const err = new ContractError(1001, 'Group not found.');
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(ContractError);
      expect(err.name).toBe('ContractError');
      expect(err.code).toBe(1001);
      expect(err.message).toBe('Group not found.');
    });

    it('parses known and unknown Soroban contract error codes', () => {
      const existing = new ContractError(2001, 'Already member');
      expect(parseContractError(existing)).toBe(existing);

      const known = parseContractError({
        error: 'HostError: Error(Contract, #1002) while invoking join_group',
      });
      expect(known.code).toBe(1002);
      expect(known.message).toBe(CONTRACT_ERROR_MESSAGES[1002]);

      const unknownCode = parseContractError({
        message: 'HostError: Error(Contract, #9999)',
      });
      expect(unknownCode.code).toBe(9999);
      expect(unknownCode.message).toBe('Contract error #9999');

      const plainObj = parseContractError({ message: 'Network timeout' });
      expect(plainObj.code).toBeNull();
      expect(plainObj.message).toBe('Network timeout');

      const primitive = parseContractError('raw failure');
      expect(primitive.code).toBeNull();
      expect(primitive.message).toBe('raw failure');

      const emptyObj = parseContractError({ foo: 'bar' });
      expect(emptyObj.code).toBeNull();
      expect(emptyObj.message).toBe('[object Object]');
    });

    it('exposes canonical contract function names', () => {
      expect(CONTRACT_FUNCTIONS.CREATE_GROUP).toBe('create_group');
      expect(CONTRACT_FUNCTIONS.CONTRIBUTE).toBe('contribute');
      expect(CONTRACT_FUNCTIONS.EXECUTE_PAYOUT).toBe('execute_payout');
    });
  });

  describe('type contracts', () => {
    it('exports domain and utility types accurately', () => {
      expectTypeOf<GroupStatus>().toEqualTypeOf<'active' | 'completed' | 'pending'>();
      expectTypeOf<MemberStatus>().toEqualTypeOf<'active' | 'inactive' | 'pending' | 'removed'>();
      expectTypeOf<PayoutStatus>().toEqualTypeOf<'completed' | 'next' | 'upcoming'>();
      expectTypeOf<TransactionType>().toEqualTypeOf<
        'payment' | 'swap' | 'deposit' | 'withdraw' | 'claimable' | 'other'
      >();
      expectTypeOf<ValidateAddressResult>().toEqualTypeOf<{ valid: boolean; error?: string }>();
      expectTypeOf(formatStroops).parameters.toEqualTypeOf<
        [stroops: bigint | number, options?: FormatAmountOptions]
      >();
      expectTypeOf(formatDate).parameters.toEqualTypeOf<
        [input: string | number | Date, options?: FormatDateOptions]
      >();
      expectTypeOf(formatAddress).parameters.toEqualTypeOf<
        [address: string, options?: FormatAddressOptions]
      >();
      expectTypeOf<Transaction['status']>().toEqualTypeOf<'success' | 'failed' | 'pending'>();
      expectTypeOf<PaginationMeta['totalPages']>().toEqualTypeOf<number>();
    });
  });
});
