import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { apiRequest, onConnectionChange, getConnectionStatus } from '../apiClient';

describe('apiClient', () => {
  let fetchMock: MockInstance<typeof fetch>;

  beforeEach(() => {
    fetchMock = vi.spyOn(globalThis, 'fetch');
    localStorage.clear();
    vi.stubGlobal('navigator', { onLine: true });
  });

  afterEach(() => {
    fetchMock.mockRestore();
    vi.unstubAllGlobals();
  });

  it('sends typed JSON bodies and bearer authentication', async () => {
    localStorage.setItem('auth_token', 'test-token');
    fetchMock.mockResolvedValueOnce(Response.json({ data: { ok: true } }));

    await expect(
      apiRequest<{ ok: boolean }>('/test', {
        method: 'POST',
        authenticated: true,
        body: { value: 42 },
      })
    ).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/test'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        }),
        body: JSON.stringify({ value: 42 }),
      })
    );
  });

  it('requires authentication before making a request', async () => {
    await expect(apiRequest('/private', { authenticated: true })).rejects.toThrow(
      'Authentication required'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns null for accepted statuses', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));

    await expect(apiRequest<null>('/missing', { acceptedStatuses: [404] })).resolves.toBeNull();
  });

  it('throws the first API envelope error', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        data: null,
        errors: [{ code: 'BAD_REQUEST', message: 'Invalid request' }],
      })
    );

    await expect(apiRequest('/test')).rejects.toThrow('Invalid request');
  });

  describe('Offline detection', () => {
    it('proactively detects offline status and throws before making a request', async () => {
      vi.stubGlobal('navigator', { onLine: false });

      await expect(apiRequest('/test/success', { retries: 1 })).rejects.toThrow(
        'OFFLINE:'
      );

      // Should not have attempted fetch
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('retries when offline and succeeds once back online', async () => {
      vi.stubGlobal('navigator', { onLine: false });

      fetchMock.mockResolvedValueOnce(
        Response.json({ data: { id: '1', name: 'Back Online' } })
      );

      // Start the request (will fail first with OFFLINE, wait for online)
      const requestPromise = apiRequest<{ id: string; name: string }>('/test/online-retry', {
        retries: 2,
      });

      // Small delay to enter the wait state
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Come back online
      vi.stubGlobal('navigator', { onLine: true });
      window.dispatchEvent(new Event('online'));

      const result = await requestPromise;
      expect(result).toEqual({ id: '1', name: 'Back Online' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('uses exponential backoff on transient failures', async () => {
      let attemptCount = 0;
      fetchMock.mockImplementation(async () => {
        attemptCount++;
        if (attemptCount <= 2) {
          return new Response(null, { status: 503, statusText: 'Service Unavailable' });
        }
        return Response.json({ data: { success: true } });
      });

      const result = await apiRequest<{ success: boolean }>('/test/backoff', { retries: 3 });
      expect(result).toEqual({ success: true });
      expect(attemptCount).toBe(3);
    });

    it('throws error after all retries exhausted', async () => {
      vi.stubGlobal('navigator', { onLine: false });

      await expect(apiRequest('/test/fail-all', { retries: 2 })).rejects.toThrow(
        'OFFLINE:'
      );

      // Should never have called fetch
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('Connection status', () => {
    it('returns online when navigator.onLine is true', () => {
      vi.stubGlobal('navigator', { onLine: true });
      expect(getConnectionStatus()).toBe('online');
    });

    it('returns offline when navigator.onLine is false', () => {
      vi.stubGlobal('navigator', { onLine: false });
      expect(getConnectionStatus()).toBe('offline');
    });

    it('notifies subscribers on connection status changes', async () => {
      const changes: boolean[] = [];
      const unsubscribe = onConnectionChange((online) => {
        changes.push(online);
      });

      vi.stubGlobal('navigator', { onLine: false });

      try {
        await apiRequest('/test', { retries: 1 });
      } catch {
        // Expected
      }

      expect(changes.length).toBeGreaterThanOrEqual(1);
      expect(changes[0]).toBe(false);

      unsubscribe();
    });
  });
});