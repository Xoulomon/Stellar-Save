import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { render } from '../../scripts/generate-contract-types.mjs';
import { CONTRACT_METHODS, isContractMethod } from '../generated/contractMethods';
import { getCycles } from '../hooks/useGroupAnalytics';
// @ts-expect-error — plain ESM script without type declarations

const abi = JSON.parse(
  readFileSync(join(__dirname, '../../../packages/sdk/src/contractAbi.json'), 'utf8')
) as { methods: string[] };

describe('generated contract types', () => {
  it('matches the canonical ABI', () => {
    expect([...CONTRACT_METHODS]).toEqual(abi.methods);
  });

  it('is up to date with the generator output', () => {
    const file = readFileSync(join(__dirname, '../generated/contractMethods.ts'), 'utf8');
    expect(file).toBe(
      render(
        JSON.parse(
          readFileSync(join(__dirname, '../../../packages/sdk/src/contractAbi.json'), 'utf8')
        )
      )
    );
  });

  it('isContractMethod narrows correctly', () => {
    expect(isContractMethod('create_group')).toBe(true);
    expect(isContractMethod('nope')).toBe(false);
    expect(isContractMethod(42)).toBe(false);
  });
});

describe('getCycles', () => {
  it('returns [] when cycles is missing or not an array', () => {
    expect(getCycles({})).toEqual([]);
    expect(getCycles({ cycles: 'x' })).toEqual([]);
  });
  it('returns the cycles array when present', () => {
    const cycles = [{ cycleNumber: 1 }];
    expect(getCycles({ cycles })).toBe(cycles);
  });
});
