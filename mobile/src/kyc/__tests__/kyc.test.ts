import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KycClient, pollKycStatus, type KycStatusResult } from '../kycApi';
import { canAccessFiatRamp } from '../kycGate';
import { validateKycFields } from '../validation';

describe('mobile KYC modules', () => {
  describe('validateKycFields', () => {
    const validPayload = {
      fullName: 'Ada Lovelace',
      dateOfBirth: '1992-07-14',
      country: 'NG',
      documentImageBase64: 'base64-image-bytes',
    };

    it('accepts valid KYC submission fields', () => {
      expect(validateKycFields(validPayload)).toEqual({ valid: true, errors: {} });
    });

    it('flags every invalid or missing field with descriptive messages', () => {
      const result = validateKycFields({
        fullName: ' ',
        dateOfBirth: '14/07/1992',
        country: 'nigeria',
        documentImageBase64: '',
      });

      expect(result.valid).toBe(false);
      expect(result.errors).toEqual({
        fullName: 'Full name is required.',
        dateOfBirth: 'Date of birth must be in YYYY-MM-DD format.',
        country: 'Country must be an ISO 3166-1 alpha-2 code.',
        documentImageBase64: 'A captured ID document is required.',
      });
    });

    it('rejects single-character names and empty objects', () => {
      expect(validateKycFields({ ...validPayload, fullName: 'A' }).valid).toBe(false);
      const emptyResult = validateKycFields({});
      expect(emptyResult.valid).toBe(false);
      expect(Object.keys(emptyResult.errors)).toHaveLength(4);
    });
  });

  describe('canAccessFiatRamp', () => {
    it('allows pending and approved statuses and blocks rejected, expired, or undefined', () => {
      expect(canAccessFiatRamp('pending')).toBe(true);
      expect(canAccessFiatRamp('approved')).toBe(true);
      expect(canAccessFiatRamp('rejected')).toBe(false);
      expect(canAccessFiatRamp('expired')).toBe(false);
      expect(canAccessFiatRamp(undefined)).toBe(false);
    });
  });

  describe('KycClient and pollKycStatus', () => {
    const fetchMock = vi.fn<typeof fetch>();

    beforeEach(() => {
      fetchMock.mockReset();
      vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    });

    it('submits KYC fields with bearer auth header and returns parsed result', async () => {
      const expected: KycStatusResult = {
        userId: 'user-1',
        status: 'pending',
        kycId: 'kyc-123',
      };
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify(expected), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      const client = new KycClient({ baseUrl: 'https://api.example.com', authToken: 'tok-1' });
      const result = await client.submit({
        fullName: 'Ada Lovelace',
        dateOfBirth: '1992-07-14',
        country: 'NG',
        documentImageBase64: 'img',
      });

      expect(result).toEqual(expected);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.example.com/api/kyc/submit',
        expect.objectContaining({
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-1',
          },
        })
      );
    });

    it('surfaces server error messages or HTTP status fallback on submit failure', async () => {
      const client = new KycClient({ baseUrl: 'https://api.example.com', authToken: 'tok-1' });

      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Duplicate document' }), { status: 409 })
      );
      await expect(
        client.submit({
          fullName: 'Ada Lovelace',
          dateOfBirth: '1992-07-14',
          country: 'NG',
          documentImageBase64: 'img',
        })
      ).rejects.toThrow('Duplicate document');

      fetchMock.mockResolvedValueOnce(new Response('bad gateway', { status: 502 }));
      await expect(
        client.submit({
          fullName: 'Ada Lovelace',
          dateOfBirth: '1992-07-14',
          country: 'NG',
          documentImageBase64: 'img',
        })
      ).rejects.toThrow('KYC submission failed (502)');
    });

    it('fetches KYC status and throws on non-OK HTTP status', async () => {
      const client = new KycClient({ baseUrl: 'https://api.example.com', authToken: 'tok-1' });

      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ userId: 'user-1', status: 'approved' }), { status: 200 })
      );
      await expect(client.getStatus()).resolves.toEqual({ userId: 'user-1', status: 'approved' });

      fetchMock.mockResolvedValueOnce(new Response('unauthorized', { status: 401 }));
      await expect(client.getStatus()).rejects.toThrow('Failed to fetch KYC status (401)');
    });

    it('polls until a terminal status is reached', async () => {
      vi.useFakeTimers();
      const client = new KycClient({ baseUrl: 'https://api.example.com', authToken: 'tok-1' });
      const getStatusSpy = vi
        .spyOn(client, 'getStatus')
        .mockResolvedValueOnce({ userId: 'u1', status: 'pending' })
        .mockResolvedValueOnce({ userId: 'u1', status: 'pending' })
        .mockResolvedValueOnce({ userId: 'u1', status: 'approved' });

      const promise = pollKycStatus(client, { intervalMs: 1_000, timeoutMs: 10_000 });
      await vi.advanceTimersByTimeAsync(2_000);

      await expect(promise).resolves.toEqual({ userId: 'u1', status: 'approved' });
      expect(getStatusSpy).toHaveBeenCalledTimes(3);
    });

    it('throws timeout error when status stays pending past timeoutMs', async () => {
      vi.useFakeTimers();
      const client = new KycClient({ baseUrl: 'https://api.example.com', authToken: 'tok-1' });
      vi.spyOn(client, 'getStatus').mockResolvedValue({ userId: 'u1', status: 'pending' });

      const promise = pollKycStatus(client, { intervalMs: 1_000, timeoutMs: 2_500 });
      const assertion = expect(promise).rejects.toThrow(
        'Timed out waiting for KYC status to resolve.'
      );
      await vi.advanceTimersByTimeAsync(3_000);
      await assertion;
    });
  });
});
