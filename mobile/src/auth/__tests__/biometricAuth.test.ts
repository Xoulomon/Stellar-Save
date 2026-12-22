import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as LocalAuthMock from '../../__mocks__/expo-local-authentication';
import * as SecureStoreMock from '../../__mocks__/expo-secure-store';
import {
  authenticate,
  authenticateWithBiometric,
  authenticateWithPin,
  checkBiometricSupport,
  clearPin,
  hasPin,
  savePin,
} from '../biometricAuth';

describe('biometricAuth', () => {
  beforeEach(() => {
    LocalAuthMock.__reset();
    SecureStoreMock.__reset();
  });

  describe('checkBiometricSupport', () => {
    it('reports hardware, enrollment, and supported biometric types', async () => {
      const support = await checkBiometricSupport();
      expect(support).toEqual({
        isAvailable: true,
        isEnrolled: true,
        types: [
          LocalAuthMock.AuthenticationType.FACIAL_RECOGNITION,
          LocalAuthMock.AuthenticationType.FINGERPRINT,
        ],
      });
    });

    it('skips enrollment and type queries when hardware is unavailable', async () => {
      LocalAuthMock.__configure({ hasHardware: false, isEnrolled: true });
      const support = await checkBiometricSupport();
      expect(support).toEqual({
        isAvailable: false,
        isEnrolled: false,
        types: [],
      });
    });

    it('reports available but not enrolled when biometrics are not configured', async () => {
      LocalAuthMock.__configure({ hasHardware: true, isEnrolled: false });
      const support = await checkBiometricSupport();
      expect(support.isAvailable).toBe(true);
      expect(support.isEnrolled).toBe(false);
    });
  });

  describe('authenticateWithBiometric', () => {
    it('returns success and passes custom prompt options', async () => {
      const result = await authenticateWithBiometric('Sign transfer');
      expect(result).toEqual({
        success: true,
        method: 'biometric',
        error: undefined,
      });
      expect(LocalAuthMock.__getLastOptions()).toEqual({
        promptMessage: 'Sign transfer',
        fallbackLabel: 'Use PIN',
        disableDeviceFallback: true,
      });
    });

    it('returns error code when biometric authentication fails', async () => {
      LocalAuthMock.__configure({
        authResult: { success: false, error: 'user_cancel' },
      });
      const result = await authenticateWithBiometric();
      expect(result).toEqual({
        success: false,
        method: 'biometric',
        error: 'user_cancel',
      });
    });

    it('catches native exceptions and returns a structured AuthResult', async () => {
      LocalAuthMock.__configure({
        shouldThrow: new Error('Biometric sensor locked'),
      });
      const result = await authenticateWithBiometric('Unlock');
      expect(result).toEqual({
        success: false,
        method: 'biometric',
        error: 'Biometric sensor locked',
      });
    });
  });

  describe('PIN management and verification', () => {
    it('stores a SHA-256 digest rather than plaintext and verifies matching PINs', async () => {
      expect(await hasPin()).toBe(false);
      expect(await authenticateWithPin('123456')).toEqual({
        success: false,
        method: 'pin',
        error: 'No PIN has been set up.',
      });

      await savePin('123456');
      expect(await hasPin()).toBe(true);

      const rawStored = await SecureStoreMock.getItemAsync('stellar_save_pin');
      expect(rawStored).toMatch(/^[0-9a-f]{64}$/);
      expect(rawStored).not.toBe('123456');

      expect(await authenticateWithPin('123456')).toEqual({
        success: true,
        method: 'pin',
        error: undefined,
      });

      expect(await authenticateWithPin('000000')).toEqual({
        success: false,
        method: 'pin',
        error: 'Incorrect PIN. Please try again.',
      });

      await clearPin();
      expect(await hasPin()).toBe(false);
    });
  });

  describe('unified authenticate', () => {
    it('uses biometrics directly when available, enrolled, and successful', async () => {
      const pinFallback = vi.fn().mockResolvedValue('999999');
      const result = await authenticate('Confirm payout', pinFallback);

      expect(result).toEqual({ success: true, method: 'biometric', error: undefined });
      expect(pinFallback).not.toHaveBeenCalled();
    });

    it('falls back to PIN when biometric verification fails', async () => {
      await savePin('654321');
      LocalAuthMock.__configure({
        authResult: { success: false, error: 'authentication_failed' },
      });
      const pinFallback = vi.fn().mockResolvedValue('654321');

      const result = await authenticate('Confirm payout', pinFallback);
      expect(pinFallback).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ success: true, method: 'pin', error: undefined });
    });

    it('goes straight to PIN fallback when biometrics are not enrolled', async () => {
      await savePin('112233');
      LocalAuthMock.__configure({ hasHardware: true, isEnrolled: false });
      const pinFallback = vi.fn().mockResolvedValue('112233');

      const result = await authenticate('Unlock wallet', pinFallback);
      expect(pinFallback).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ success: true, method: 'pin', error: undefined });
    });
  });
});
