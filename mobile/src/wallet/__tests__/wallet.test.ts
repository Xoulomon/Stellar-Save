import { beforeEach, describe, expect, it } from 'vitest';

import * as LinkingMock from '../../__mocks__/expo-linking';
import * as SecureStoreMock from '../../__mocks__/expo-secure-store';
import * as StellarSdkMock from '../../__mocks__/stellar-sdk';
import {
  createWallet,
  getActiveWallet,
  importFromRecoveryPhrase,
  importFromSecretKey,
} from '../keyManagement';
import { clearSecretKey, loadSecretKey, saveSecretKey } from '../secureStore';
import {
  cancelExternalSignature,
  handleSigningCallback,
  requestExternalSignature,
  signWithLocalKeypair,
} from '../signing';

describe('mobile wallet modules', () => {
  beforeEach(() => {
    SecureStoreMock.__reset();
    LinkingMock.__reset();
    StellarSdkMock.__reset();
    cancelExternalSignature();
  });

  describe('secureStore', () => {
    it('saves, loads, and clears the secret key with WHEN_UNLOCKED accessibility', async () => {
      expect(await loadSecretKey()).toBeNull();

      await saveSecretKey('SSECRETKEY1234567890');
      expect(await loadSecretKey()).toBe('SSECRETKEY1234567890');
      expect(SecureStoreMock.__getRecordedOptions('stellar_save_secret_key')).toEqual({
        keychainAccessible: SecureStoreMock.WHEN_UNLOCKED,
      });

      await clearSecretKey();
      expect(await loadSecretKey()).toBeNull();
    });
  });

  describe('keyManagement', () => {
    it('creates a wallet and persists its secret key', async () => {
      const wallet = await createWallet();
      expect(wallet.publicKey.startsWith('G')).toBe(true);
      expect(wallet.secretKey.startsWith('S')).toBe(true);
      expect(await loadSecretKey()).toBe(wallet.secretKey);
      expect(await getActiveWallet()).toEqual({ secretKey: wallet.secretKey });
    });

    it('imports an existing wallet from a valid secret key', async () => {
      const secret = `S${'Z'.repeat(55)}`;
      const wallet = await importFromSecretKey(secret);

      expect(wallet).toEqual({
        publicKey: `G${'Z'.repeat(55)}`,
        secretKey: secret,
      });
      expect(await getActiveWallet()).toEqual({ secretKey: secret });
    });

    it('throws when importing an invalid secret key without persisting', async () => {
      await expect(importFromSecretKey('INVALID')).rejects.toThrow('Invalid Stellar secret key');
      expect(await getActiveWallet()).toBeNull();
    });

    it('throws explicit not-yet-implemented error for recovery phrase import', async () => {
      await expect(importFromRecoveryPhrase('word1 word2 word3')).rejects.toThrow(
        'Recovery-phrase import not yet implemented'
      );
    });
  });

  describe('signing', () => {
    const secret = `S${'M'.repeat(55)}`;
    const network = StellarSdkMock.Networks.TESTNET;

    it('signs XDR locally with the provided secret key', () => {
      const signed = signWithLocalKeypair('AAAA_TX_XDR', secret, network);
      expect(signed).toBe(`SIGNED(AAAA_TX_XDR|${network}|G${'M'.repeat(55)})`);
    });

    it('completes an external SEP-7 signature flow via deep-link callback', async () => {
      const pending = requestExternalSignature('AAAA_XDR', 'stellarsave://sign-callback');

      const opened = LinkingMock.__getOpenedUrls();
      expect(opened).toHaveLength(1);
      expect(opened[0]).toBe(
        `stellar:tx?xdr=${encodeURIComponent('AAAA_XDR')}&callback=${encodeURIComponent('stellarsave://sign-callback')}`
      );

      // Rejects a concurrent request while one is pending
      const concurrent = await requestExternalSignature('BBBB_XDR', 'stellarsave://sign-callback');
      expect(concurrent).toEqual({
        status: 'failure',
        error: 'A signature request is already pending.',
      });

      handleSigningCallback('stellarsave://sign-callback?signed_xdr=SIGNED_EXT_XDR');
      await expect(pending).resolves.toEqual({
        status: 'success',
        signedXdr: 'SIGNED_EXT_XDR',
      });
    });

    it('fails external signature when callback omits signed_xdr', async () => {
      const pending = requestExternalSignature('AAAA_XDR', 'stellarsave://sign-callback');
      handleSigningCallback('stellarsave://sign-callback?cancelled=true');
      await expect(pending).resolves.toEqual({
        status: 'failure',
        error: 'External wallet did not return a signed transaction.',
      });
    });

    it('handles Linking.openURL rejection cleanly and clears pending session', async () => {
      LinkingMock.__setOpenUrlError(new Error('No wallet app installed'));

      const result = await requestExternalSignature('AAAA_XDR', 'stellarsave://sign-callback');
      expect(result).toEqual({
        status: 'failure',
        error: 'No wallet app installed',
      });

      // Subsequent request is allowed because session was cleared
      LinkingMock.__setOpenUrlError('raw open error');
      const second = await requestExternalSignature('BBBB_XDR', 'stellarsave://sign-callback');
      expect(second).toEqual({
        status: 'failure',
        error: 'raw open error',
      });
    });

    it('cancels a pending signature and ignores callbacks when idle', async () => {
      // Safe no-op when no session is pending
      handleSigningCallback('stellarsave://sign-callback?signed_xdr=IGNORED');
      cancelExternalSignature();

      const pending = requestExternalSignature('AAAA_XDR', 'stellarsave://sign-callback');
      cancelExternalSignature();
      await expect(pending).resolves.toEqual({
        status: 'failure',
        error: 'Cancelled by user.',
      });
    });
  });
});
