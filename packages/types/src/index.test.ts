/**
 * Structural and type-level tests for @stellar-save/types.
 *
 * Because this package contains only TypeScript types (no runtime values),
 * the tests verify that:
 *  1. Every exported name is importable (the module resolves).
 *  2. The runtime-visible shape of the exports is empty
 *     (types are erased at compile time — nothing ships as a value).
 *  3. Discriminated unions, domain entities, and API envelopes preserve
 *     their exact compile-time contracts.
 */

import { describe, expect, expectTypeOf, it } from 'vitest';

import * as Types from './index';

import type {
  ApiError,
  ApiResponse,
  GroupStatus,
  MemberStatus,
  PaginatedResponse,
  PaginationMeta,
  PayoutStatus,
  Transaction,
  TransactionType,
} from './index';

// ── Module shape ──────────────────────────────────────────────────────────────

describe('@stellar-save/types module', () => {
  it('exports nothing at runtime (pure types package)', () => {
    // After TypeScript erases types the module object must be empty.
    const keys = Object.keys(Types);
    expect(keys).toEqual([]);
  });
});

// ── Compile-time structural checks (type-level tests) ────────────────────────

describe('GroupStatus', () => {
  it('accepts all valid literals and enforces exact union members', () => {
    const statuses: GroupStatus[] = ['active', 'completed', 'pending'];
    expect(statuses).toHaveLength(3);
    expectTypeOf<GroupStatus>().toEqualTypeOf<'active' | 'completed' | 'pending'>();
  });
});

describe('MemberStatus', () => {
  it('accepts all valid literals and enforces exact union members', () => {
    const statuses: MemberStatus[] = ['active', 'inactive', 'pending', 'removed'];
    expect(statuses).toHaveLength(4);
    expectTypeOf<MemberStatus>().toEqualTypeOf<'active' | 'inactive' | 'pending' | 'removed'>();
  });
});

describe('PayoutStatus', () => {
  it('accepts all valid literals and enforces exact union members', () => {
    const statuses: PayoutStatus[] = ['completed', 'next', 'upcoming'];
    expect(statuses).toHaveLength(3);
    expectTypeOf<PayoutStatus>().toEqualTypeOf<'completed' | 'next' | 'upcoming'>();
  });
});

describe('TransactionType', () => {
  it('accepts all valid literals and enforces exact union members', () => {
    const types: TransactionType[] = [
      'payment',
      'swap',
      'deposit',
      'withdraw',
      'claimable',
      'other',
    ];
    expect(types).toHaveLength(6);
    expectTypeOf<TransactionType>().toEqualTypeOf<
      'payment' | 'swap' | 'deposit' | 'withdraw' | 'claimable' | 'other'
    >();
  });
});

describe('Transaction', () => {
  it('accepts a minimal valid transaction object', () => {
    const tx: Transaction = {
      id: 'tx-1',
      hash: 'abc123',
      createdAt: '2024-01-15T00:00:00Z',
      type: 'payment',
      amount: '100',
      assetCode: 'XLM',
      from: 'GAAZI4TCR3TY5OJHCTJC2A4QSY5MGZTPVAJFO3T55V3L7RPLM3U6VJ6Q',
      status: 'success',
      fee: '100',
    };
    expect(tx.id).toBe('tx-1');
    expect(tx.assetIssuer).toBeUndefined();
    expectTypeOf(tx.status).toEqualTypeOf<'success' | 'failed' | 'pending'>();
    expectTypeOf(tx.to).toEqualTypeOf<string | undefined>();
    expectTypeOf(tx.memo).toEqualTypeOf<string | undefined>();
  });

  it('accepts optional fields', () => {
    const tx: Transaction = {
      id: 'tx-2',
      hash: 'def456',
      createdAt: '2024-01-16T00:00:00Z',
      type: 'swap',
      amount: '50',
      assetCode: 'USDC',
      assetIssuer: 'GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGZUVZO2Y3A23YIHTJ3L7GN',
      from: 'GAAZI4TCR3TY5OJHCTJC2A4QSY5MGZTPVAJFO3T55V3L7RPLM3U6VJ6Q',
      to: 'GBHXGGEKJNVVSXK997FY5F3T4AFF3VZBPVF6DFZJ3LHKPNX26EPLHFP',
      memo: 'swap memo',
      status: 'pending',
      fee: '200',
    };
    expect(tx.assetIssuer).toBeTruthy();
    expect(tx.memo).toBe('swap memo');
  });
});

describe('PaginationMeta', () => {
  it('accepts a valid pagination object', () => {
    const meta: PaginationMeta = {
      page: 1,
      pageSize: 20,
      totalItems: 100,
      totalPages: 5,
      hasNextPage: true,
      hasPrevPage: false,
    };
    expect(meta.totalPages).toBe(5);
    expectTypeOf<PaginationMeta['hasNextPage']>().toEqualTypeOf<boolean>();
    expectTypeOf<PaginationMeta['totalItems']>().toEqualTypeOf<number>();
  });
});

describe('ApiError', () => {
  it('accepts a minimal error without field errors', () => {
    const err: ApiError = { code: 'NOT_FOUND', message: 'Resource not found' };
    expect(err.errors).toBeUndefined();
    expectTypeOf<ApiError['errors']>().toEqualTypeOf<Record<string, string[]> | undefined>();
  });

  it('accepts field-level validation errors', () => {
    const err: ApiError = {
      code: 'VALIDATION_ERROR',
      message: 'Request is invalid',
      errors: { amount: ['Must be positive'], assetCode: ['Required'] },
    };
    expect(Object.keys(err.errors ?? {})).toHaveLength(2);
  });
});

describe('ApiResponse', () => {
  it('wraps an arbitrary payload', () => {
    const resp: ApiResponse<{ id: string }> = {
      data: { id: 'abc' },
      timestamp: '2024-01-15T00:00:00Z',
    };
    expect(resp.data.id).toBe('abc');
    expectTypeOf(resp.data).toEqualTypeOf<{ id: string }>();
    expectTypeOf(resp.timestamp).toEqualTypeOf<string>();
  });
});

describe('PaginatedResponse', () => {
  it('wraps an array with pagination meta', () => {
    const resp: PaginatedResponse<{ id: string }> = {
      data: [{ id: '1' }, { id: '2' }],
      meta: {
        page: 1,
        pageSize: 10,
        totalItems: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      },
      timestamp: '2024-01-15T00:00:00Z',
    };
    expect(resp.data).toHaveLength(2);
    expect(resp.meta.hasNextPage).toBe(false);
    expectTypeOf(resp.data).toEqualTypeOf<{ id: string }[]>();
    expectTypeOf(resp.meta).toEqualTypeOf<PaginationMeta>();
  });
});
