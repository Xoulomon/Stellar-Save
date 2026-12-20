import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as SecureStoreMock from '../../__mocks__/expo-secure-store';
import * as StellarSdkMock from '../../__mocks__/stellar-sdk';
import { saveSecretKey } from '../../wallet/secureStore';
import {
  ContractError,
  createGroup,
  getGroup,
  getXlmBalance,
  joinGroup,
  listGroups,
  parseContractError,
} from '../contractService';
import { resetMaestroFixtures } from '../maestroFixtures';

describe('contractService', () => {
  beforeEach(() => {
    SecureStoreMock.__reset();
    StellarSdkMock.__reset();
    resetMaestroFixtures();
  });

  afterEach(() => {
    vi.resetModules();
    delete process.env.EXPO_PUBLIC_CONTRACT_ID;
    delete process.env.EXPO_PUBLIC_MAESTRO_TESTING;
    delete (globalThis as { __DEV__?: boolean }).__DEV__;
  });

  describe('ContractError and parseContractError', () => {
    it('maps known Soroban error codes to user-friendly messages', () => {
      const err = new ContractError('GroupFull', 'raw: GroupFull');
      expect(err).toBeInstanceOf(Error);
      expect(err.code).toBe('GroupFull');
      expect(err.message).toBe('raw: GroupFull');
      expect(err.userMessage).toBe('This group is already full.');

      const invalidState = new ContractError('InvalidState', 'raw: InvalidState');
      expect(invalidState.userMessage).toBe(
        "This action is not allowed in the group's current state."
      );
    });

    it('falls back to the raw message when code is null or unknown', () => {
      const unknown = new ContractError('UnknownVariant', 'Something broke');
      expect(unknown.userMessage).toBe('Something broke');

      const noCode = new ContractError(null, 'Network down');
      expect(noCode.userMessage).toBe('Network down');
    });

    it('returns existing ContractError instances unchanged', () => {
      const existing = new ContractError('NotMember', 'Not a member');
      expect(parseContractError(existing)).toBe(existing);
    });

    it('extracts known error codes from Error instances and raw values', () => {
      const parsedFromError = parseContractError(
        new Error('Simulation failed: HostError(AlreadyMember)')
      );
      expect(parsedFromError.code).toBe('AlreadyMember');
      expect(parsedFromError.userMessage).toBe('You are already a member of this group.');

      const parsedFromString = parseContractError('Error: InsufficientBalance');
      expect(parsedFromString.code).toBe('InsufficientBalance');
      expect(parsedFromString.userMessage).toBe(
        'Insufficient XLM balance to complete this action.'
      );

      const unknownRaw = parseContractError('unexpected failure');
      expect(unknownRaw.code).toBeNull();
      expect(unknownRaw.userMessage).toBe('unexpected failure');
    });
  });

  describe('read operations without CONTRACT_ID', () => {
    it('returns an empty list and null group when CONTRACT_ID is unset', async () => {
      await expect(listGroups()).resolves.toEqual([]);
      await expect(getGroup('1')).resolves.toBeNull();
    });
  });

  describe('createGroup and joinGroup', () => {
    const validSecret = `S${'K'.repeat(55)}`;

    it('throws ContractError when no wallet secret is stored', async () => {
      await expect(
        createGroup({
          contributionAmount: 100_000_000n,
          cycleDuration: 86_400n,
          maxMembers: 5,
        })
      ).rejects.toMatchObject({
        code: null,
        userMessage: 'No wallet found. Please set up your wallet first.',
      });
    });

    it('signs and submits createGroup transaction when wallet is present', async () => {
      await saveSecretKey(validSecret);

      const hash = await createGroup({
        contributionAmount: 500_000_000n,
        cycleDuration: 604_800n,
        maxMembers: 6,
      });

      expect(hash).toBe('mock-tx-hash-0001');
      const submitted = StellarSdkMock.__getSubmittedTransactions();
      expect(submitted).toHaveLength(1);
      expect(submitted[0]?.operations[0]?.name).toBe('create_group');
      expect(submitted[0]?.signers).toEqual([`G${'K'.repeat(55)}`]);
    });

    it('signs and submits joinGroup transaction and wraps contract errors', async () => {
      await saveSecretKey(validSecret);

      const hash = await joinGroup({ groupId: 42n });
      expect(hash).toBe('mock-tx-hash-0001');

      const submitted = StellarSdkMock.__getSubmittedTransactions();
      expect(submitted[0]?.operations[0]?.name).toBe('join_group');

      StellarSdkMock.__configureHorizon({
        submitTransactionImpl: async () => {
          throw new Error('Soroban diagnostic: GroupFull');
        },
      });

      await expect(joinGroup({ groupId: 42n })).rejects.toMatchObject({
        code: 'GroupFull',
        userMessage: 'This group is already full.',
      });
    });
  });

  describe('getXlmBalance', () => {
    it('returns native XLM balance from Horizon', async () => {
      await expect(getXlmBalance('GBBBBB')).resolves.toBe('250.5000000');
    });

    it('returns "0" when account has no native balance entry or returns 404', async () => {
      StellarSdkMock.__configureHorizon({
        loadAccountImpl: async (pk) => ({
          accountId: pk,
          balances: [{ asset_type: 'credit_alphanum4', balance: '10.0' }],
        }),
      });
      await expect(getXlmBalance('GBBBBB')).resolves.toBe('0');

      StellarSdkMock.__configureHorizon({
        loadAccountImpl: async () => {
          throw new Error('Request failed with status code 404');
        },
      });
      await expect(getXlmBalance('GNEWACCOUNT')).resolves.toBe('0');
    });

    it('rethrows non-404 Horizon failures', async () => {
      StellarSdkMock.__configureHorizon({
        loadAccountImpl: async () => {
          throw new Error('Horizon 503 unavailable');
        },
      });
      await expect(getXlmBalance('GBBBBB')).rejects.toThrow('Horizon 503 unavailable');
    });
  });

  describe('MAESTRO_TEST_MODE and configured CONTRACT_ID branches', () => {
    it('uses deterministic Maestro fixtures when MAESTRO_TEST_MODE is enabled', async () => {
      (globalThis as { __DEV__?: boolean }).__DEV__ = true;
      process.env.EXPO_PUBLIC_MAESTRO_TESTING = 'true';
      vi.resetModules();

      const svc = await import('../contractService');
      const fixtures = await import('../maestroFixtures');
      fixtures.resetMaestroFixtures();

      const groups = await svc.listGroups();
      expect(groups).toHaveLength(2);
      expect((await svc.getGroup('1'))?.name).toBe('Lagos Ajo Circle');

      const newId = await svc.createGroup({
        contributionAmount: 200_000_000n,
        cycleDuration: 86_400n,
        maxMembers: 4,
      });
      expect(newId).toBe('3');

      const joinRef = await svc.joinGroup({ groupId: 1n });
      expect(joinRef).toBe('maestro-join-1');
      expect((await svc.getGroup('1'))?.memberCount).toBe(3);

      await expect(svc.getXlmBalance('GANY')).resolves.toBe('10000.0000000');
    });

    it('throws scaffold error when CONTRACT_ID is set outside Maestro mode', async () => {
      (globalThis as { __DEV__?: boolean }).__DEV__ = false;
      process.env.EXPO_PUBLIC_CONTRACT_ID = 'CDUMMYCONTRACT';
      vi.resetModules();

      const svc = await import('../contractService');
      await expect(svc.listGroups()).rejects.toThrow(
        'listGroups requires a configured CONTRACT_ID'
      );
      await expect(svc.getGroup('1')).rejects.toThrow('getGroup requires a configured CONTRACT_ID');
    });
  });
});
