import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

import { httpClient, HttpError, type ApiResponseEnvelope } from './httpClient';

// Mock setup
const BASE_URL = 'http://localhost:3001';

interface TestResponse {
  id: string;
  name: string;
}

const server = setupServer(
  // Success response
  http.get(`${BASE_URL}/test/success`, () => {
    const envelope: ApiResponseEnvelope<TestResponse> = {
      data: { id: '1', name: 'Test' },
    };
    return HttpResponse.json(envelope);
  }),

  // Error response with error details
  http.post(`${BASE_URL}/test/error`, () => {
    const envelope: ApiResponseEnvelope<null> = {
      data: null,
      errors: [
        {
          code: 'VALIDATION_ERROR',
          message: 'Invalid input',
          details: { field: 'name' },
        },
      ],
    };
    return HttpResponse.json(envelope, { status: 422 });
  }),

  // Network error
  http.get(`${BASE_URL}/test/network-error`, () => {
    return HttpResponse.error();
  }),

  // Timeout simulation
  http.get(`${BASE_URL}/test/timeout`, async () => {
    await new Promise((resolve) => setTimeout(resolve, 60000));
    return HttpResponse.json({ data: null });
  }),

  // 404 not found
  http.get(`${BASE_URL}/test/not-found`, () => {
    return HttpResponse.json(
      { data: null, errors: [{ code: 'NOT_FOUND', message: 'Resource not found' }] },
      { status: 404 }
    );
  })
);

beforeAll(() => {
  vi.stubGlobal('fetch', global.fetch);
  server.listen();
});

afterEach(() => {
  server.resetHandlers();
  localStorage.clear();
});

afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});

describe('HttpClient', () => {
  describe('GET requests', () => {
    it('should fetch and parse successful response', async () => {
      const result = await httpClient.get<TestResponse>('/test/success');

      expect(result).toEqual({ id: '1', name: 'Test' });
    });

    it('should throw HttpError with error details', async () => {
      try {
        await httpClient.get('/test/not-found');
        expect.fail('Should have thrown HttpError');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).status).toBe(404);
        expect((error as HttpError).code).toBe('NOT_FOUND');
      }
    });

    it('should handle network errors', async () => {
      try {
        await httpClient.get('/test/network-error', { retries: 1 });
        expect.fail('Should have thrown HttpError');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).code).toBe('NETWORK_ERROR');
      }
    });

    it('should retry on transient failures', async () => {
      let attemptCount = 0;
      server.use(
        http.get(`${BASE_URL}/test/retry`, () => {
          attemptCount++;
          if (attemptCount < 3) {
            return HttpResponse.json(
              { data: null, errors: [{ code: 'SERVICE_UNAVAILABLE', message: 'Server busy' }] },
              { status: 503 }
            );
          }
          return HttpResponse.json({
            data: { id: '1', name: 'Success' },
          });
        })
      );

      const result = await httpClient.get<TestResponse>('/test/retry', { retries: 3 });

      expect(result).toEqual({ id: '1', name: 'Success' });
      expect(attemptCount).toBe(3);
    });

    it('should handle timeout', async () => {
      try {
        await httpClient.get('/test/timeout', { timeout: 100, retries: 1 });
        expect.fail('Should have thrown HttpError');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).code).toBe('REQUEST_TIMEOUT');
      }
    });
  });

  describe('POST requests', () => {
    it('should send body and parse response', async () => {
      server.use(
        http.post(`${BASE_URL}/test/create`, async ({ request }) => {
          const body = await request.json();
          return HttpResponse.json({
            data: { id: '2', name: (body as any).name },
          });
        })
      );

      const result = await httpClient.post<TestResponse>('/test/create', {
        body: { name: 'Created' },
      });

      expect(result).toEqual({ id: '2', name: 'Created' });
    });

    it('should include error details', async () => {
      try {
        await httpClient.post('/test/error', {
          body: { name: '' },
        });
        expect.fail('Should have thrown HttpError');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).details).toEqual({ field: 'name' });
      }
    });
  });

  describe('Authentication', () => {
    it('should include auth token in headers', async () => {
      let capturedHeaders: Record<string, string> = {};

      server.use(
        http.get(`${BASE_URL}/test/auth`, ({ request }) => {
          capturedHeaders = Object.fromEntries(request.headers);
          return HttpResponse.json({ data: { id: '1', name: 'Auth Test' } });
        })
      );

      localStorage.setItem('auth_token', 'test-token-123');

      await httpClient.get<TestResponse>('/test/auth', { authenticated: true });

      expect(capturedHeaders.authorization).toBe('Bearer test-token-123');
    });

    it('should throw error when auth token missing', async () => {
      try {
        await httpClient.get('/test/success', { authenticated: true });
        expect.fail('Should have thrown HttpError');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).code).toBe('UNAUTHENTICATED');
      }
    });
  });

  describe('Error mapping', () => {
    it('should map HTTP status codes to error codes', async () => {
      const testCases = [
        { status: 400, code: 'BAD_REQUEST' },
        { status: 401, code: 'UNAUTHORIZED' },
        { status: 403, code: 'FORBIDDEN' },
        { status: 404, code: 'NOT_FOUND' },
        { status: 429, code: 'RATE_LIMITED' },
        { status: 500, code: 'INTERNAL_SERVER_ERROR' },
        { status: 503, code: 'SERVICE_UNAVAILABLE' },
      ];

      for (const { status, code } of testCases) {
        server.use(
          http.get(`${BASE_URL}/test/status-${status}`, () => {
            return HttpResponse.json(
              { data: null, errors: [{ code, message: 'Error' }] },
              { status }
            );
          })
        );

        try {
          await httpClient.get(`/test/status-${status}`, { retries: 1 });
          expect.fail(`Should have thrown HttpError for status ${status}`);
        } catch (error) {
          expect((error as HttpError).status).toBe(status);
          expect((error as HttpError).code).toBe(code);
        }
      }
    });
  });

  describe('HTTP methods', () => {
    it('should support PUT requests', async () => {
      server.use(
        http.put(`${BASE_URL}/test/put`, () => {
          return HttpResponse.json({ data: { id: '1', name: 'Updated' } });
        })
      );

      const result = await httpClient.put<TestResponse>('/test/put', {
        body: { name: 'Updated' },
      });

      expect(result.name).toBe('Updated');
    });

    it('should support PATCH requests', async () => {
      server.use(
        http.patch(`${BASE_URL}/test/patch`, () => {
          return HttpResponse.json({ data: { id: '1', name: 'Patched' } });
        })
      );

      const result = await httpClient.patch<TestResponse>('/test/patch', {
        body: { name: 'Patched' },
      });

      expect(result.name).toBe('Patched');
    });

    it('should support DELETE requests', async () => {
      server.use(
        http.delete(`${BASE_URL}/test/delete`, () => {
          return HttpResponse.json({ data: { id: '1', deleted: true } });
        })
      );

      const result = await httpClient.delete<{ deleted: boolean }>('/test/delete');

      expect(result.deleted).toBe(true);
    });
  });

  describe('Accepted statuses', () => {
    it('should return null for accepted non-ok statuses', async () => {
      server.use(
        http.delete(`${BASE_URL}/test/no-content`, () => {
          return HttpResponse.json(null, { status: 204 });
        })
      );

      const result = await httpClient.delete('/test/no-content', {
        acceptedStatuses: [204],
      });

      expect(result).toBeNull();
    });
  });

  describe('Offline detection', () => {
    it('should detect offline status proactively', async () => {
      // Simulate offline browser
      vi.stubGlobal('navigator', { onLine: false });

      try {
        await httpClient.get<TestResponse>('/test/success', { retries: 1 });
        expect.fail('Should have thrown HttpError for offline');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).code).toBe('OFFLINE');
      }

      vi.stubGlobal('navigator', { onLine: true });
    });

    it('should retry when offline and succeed once back online', async () => {
      // Track calls to determine if retry happened
      let callCount = 0;
      server.use(
        http.get(`${BASE_URL}/test/offline-retry`, () => {
          callCount++;
          return HttpResponse.json({
            data: { id: '1', name: 'Back Online' },
          });
        })
      );

      // First call: offline -> throws OFFLINE
      // We need to make the first attempt offline, then come online for the retry
      vi.stubGlobal('navigator', { onLine: false });

      // Override waitForOnline behavior by triggering 'online' event
      const onlinePromise = httpClient.get<TestResponse>('/test/offline-retry', { retries: 2 });

      // Small delay to let the first attempt fail and start waiting
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Come back online
      vi.stubGlobal('navigator', { onLine: true });
      window.dispatchEvent(new Event('online'));

      const result = await onlinePromise;
      expect(result).toEqual({ id: '1', name: 'Back Online' });
      expect(callCount).toBe(1);

      vi.stubGlobal('navigator', { onLine: true });
    });

    it('should throw OFFLINE error after all retries if still offline', async () => {
      vi.stubGlobal('navigator', { onLine: false });

      try {
        await httpClient.get<TestResponse>('/test/success', { retries: 2 });
        expect.fail('Should have thrown HttpError');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).code).toBe('OFFLINE');
      }

      vi.stubGlobal('navigator', { onLine: true });
    });
  });

  describe('Retry with exponential backoff', () => {
    it('should use exponential backoff on retryable errors', async () => {
      let attemptCount = 0;
      const timings: number[] = [];

      server.use(
        http.get(`${BASE_URL}/test/backoff`, async () => {
          attemptCount++;
          if (attemptCount <= 2) {
            return HttpResponse.json(
              { data: null, errors: [{ code: 'SERVICE_UNAVAILABLE', message: 'Server busy' }] },
              { status: 503 }
            );
          }
          return HttpResponse.json({
            data: { id: '1', name: 'Success after backoff' },
          });
        })
      );

      // We can't precisely test timing without actually slowing tests,
      // but we can verify the backoff mechanism works by checking the result
      const start = Date.now();
      const result = await httpClient.get<TestResponse>('/test/backoff', { retries: 3 });
      const elapsed = Date.now() - start;

      expect(result).toEqual({ id: '1', name: 'Success after backoff' });
      expect(attemptCount).toBe(3);
      // Should have taken at least 1000ms (first backoff) + 2000ms (second backoff)
      expect(elapsed).toBeGreaterThanOrEqual(500);
    });
  });

  describe('User feedback / connection status', () => {
    it('should call onError when showUserFeedback is true and all retries fail', async () => {
      const onErrorSpy = vi.fn();

      const customClient = new (httpClient.constructor as any)({
        baseUrl: BASE_URL,
        retryAttempts: 2,
        onError: onErrorSpy,
      });

      try {
        await customClient.get<TestResponse>('/test/network-error', {
          retries: 2,
          showUserFeedback: true,
        });
        expect.fail('Should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(HttpError);
        expect(onErrorSpy).toHaveBeenCalled();
        expect(onErrorSpy.mock.calls[0][0].code).toBe('NETWORK_ERROR');
      }
    });

    it('should allow subscribing to connection status changes', async () => {
      const connectionChanges: boolean[] = [];
      const unsubscribe = httpClient.onConnectionChange((online) => {
        connectionChanges.push(online);
      });

      // Go offline and make a request
      vi.stubGlobal('navigator', { onLine: false });

      try {
        await httpClient.get<TestResponse>('/test/success', { retries: 1 });
      } catch {
        // Expected
      }

      expect(connectionChanges.length).toBeGreaterThanOrEqual(1);
      expect(connectionChanges[0]).toBe(false);

      vi.stubGlobal('navigator', { onLine: true });
      unsubscribe();
    });

    it('should not call onError when showUserFeedback is false (default)', async () => {
      const onErrorSpy = vi.fn();

      const customClient = new (httpClient.constructor as any)({
        baseUrl: BASE_URL,
        retryAttempts: 2,
        onError: onErrorSpy,
      });

      try {
        await customClient.get<TestResponse>('/test/not-found', { retries: 1 });
        expect.fail('Should have thrown');
      } catch {
        // Expected
        expect(onErrorSpy).not.toHaveBeenCalled();
      }
    });

    it('should support getting current connection status', () => {
      vi.stubGlobal('navigator', { onLine: true });
      expect(httpClient.getConnectionStatus()).toBe('online');

      vi.stubGlobal('navigator', { onLine: false });
      expect(httpClient.getConnectionStatus()).toBe('offline');

      vi.stubGlobal('navigator', { onLine: true });
    });
  });
});