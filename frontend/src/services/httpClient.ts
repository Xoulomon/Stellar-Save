/**
 * Centralized HTTP client for all API calls
 *
 * Features:
 * - Typed request/response handling
 * - Automatic error mapping and normalization
 * - Built-in retry logic for transient failures
 * - Offline detection and graceful backoff
 * - Connection status subscription for user feedback
 * - Request/response logging
 * - Support for mocking via MSW (Mock Service Worker)
 *
 * Usage:
 * ```ts
 * const groups = await httpClient.get<GroupList>('/groups', {
 *   authenticated: true,
 *   retries: 3
 * });
 *
 * const group = await httpClient.post<Group>('/groups', {
 *   body: { name: 'My Group' },
 *   authenticated: true
 * });
 *
 * // Subscribe to connection status changes for UI feedback
 * httpClient.onConnectionChange((online) => {
 *   if (!online) showOfflineBanner();
 * });
 * ```
 */

import { logger } from '../utils/logger';
import { env } from '../lib/env';

export type ConnectionStatus = 'online' | 'offline' | 'unknown';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export interface ApiErrorResponse {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiResponseEnvelope<T> {
  data: T | null;
  meta?: Record<string, unknown>;
  errors?: ApiErrorResponse[];
}

export interface HttpClientOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  authenticated?: boolean;
  retries?: number;
  timeout?: number;
  headers?: Record<string, string>;
  acceptedStatuses?: number[];
  tokenKey?: string;
  /** If true, compatible HTTP errors will trigger the onError callback for user feedback */
  showUserFeedback?: boolean;
}

export interface HttpClientConfig {
  baseUrl: string;
  timeout?: number;
  retryAttempts?: number;
  /** Called when a non-retryable error occurs, or after all retries exhausted */
  onError?: (error: HttpError) => void;
  onRequest?: (method: string, path: string) => void;
  onResponse?: (method: string, path: string, status: number) => void;
}

/**
 * Centralized HTTP client with error handling, retry logic, and offline support
 */
class HttpClient {
  private baseUrl: string;
  private defaultTimeout: number;
  private defaultRetryAttempts: number;
  private onError?: (error: HttpError) => void;
  private onRequest?: (method: string, path: string) => void;
  private onResponse?: (method: string, path: string, status: number) => void;

  /** Connection status change listeners */
  private connectionCallbacks: Set<(online: boolean) => void> = new Set();

  constructor(config: HttpClientConfig) {
    this.baseUrl = config.baseUrl;
    this.defaultTimeout = config.timeout || 30000;
    this.defaultRetryAttempts = config.retryAttempts || 3;
    this.onError = config.onError;
    this.onRequest = config.onRequest;
    this.onResponse = config.onResponse;
  }

  async get<T>(path: string, options: HttpClientOptions = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  async post<T>(path: string, options: HttpClientOptions = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'POST' });
  }

  async put<T>(path: string, options: HttpClientOptions = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PUT' });
  }

  async patch<T>(path: string, options: HttpClientOptions = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PATCH' });
  }

  async delete<T>(path: string, options: HttpClientOptions = {}): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }

  /**
   * Returns the current online/offline status from the browser
   */
  getConnectionStatus(): ConnectionStatus {
    if (typeof navigator === 'undefined') return 'unknown';
    return navigator.onLine ? 'online' : 'offline';
  }

  /**
   * Subscribe to connection status changes. Returns an unsubscribe function.
   * The callback receives `true` when the browser goes online, `false` when offline.
   */
  onConnectionChange(callback: (online: boolean) => void): () => void {
    this.connectionCallbacks.add(callback);
    return () => this.connectionCallbacks.delete(callback);
  }

  /**
   * Notify all connection change listeners
   */
  private notifyConnectionChange(online: boolean): void {
    this.connectionCallbacks.forEach((cb) => cb(online));
  }

  /**
   * Proactively check if the browser reports offline and throw an Offline error.
   * This prevents unnecessary failed requests when we know the device is offline.
   */
  private checkOnline(): void {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new HttpError(0, 'OFFLINE', 'You appear to be offline. Please check your connection.');
    }
  }

  /**
   * Wait for the browser to come back online, with a check interval.
   * Used when a request fails due to offline to avoid busy-waiting with short timeouts.
   */
  private async waitForOnline(checkInterval = 2000): Promise<void> {
    return new Promise((resolve) => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        resolve();
        return;
      }
      const handleOnline = () => {
        window.removeEventListener('online', handleOnline);
        resolve();
      };
      window.addEventListener('online', handleOnline);
      // Also poll in case the online event fires before the listener is registered
      const intervalId = setInterval(() => {
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          clearInterval(intervalId);
          window.removeEventListener('online', handleOnline);
          resolve();
        }
      }, checkInterval);
    });
  }

  private async request<T>(path: string, options: HttpClientOptions): Promise<T> {
    const {
      method = 'GET',
      body,
      authenticated = false,
      retries = this.defaultRetryAttempts,
      timeout = this.defaultTimeout,
      headers: customHeaders = {},
      acceptedStatuses = [],
      tokenKey = 'auth_token',
      showUserFeedback = false,
    } = options;

    const url = `${this.baseUrl}${path}`;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        // Proactive offline check before making the request
        this.checkOnline();

        const response = await this.performRequest<T>(
          url,
          method,
          body,
          authenticated,
          timeout,
          customHeaders,
          tokenKey
        );

        if (acceptedStatuses.includes(response.status)) {
          return null as T;
        }

        this.onResponse?.(method, path, response.status);
        return response.data;
      } catch (error) {
        lastError = error as Error;

        // If the error is a non-retryable HTTP error (not offline), throw immediately
        if (
          error instanceof HttpError &&
          !this.isRetryable(error.status) &&
          error.code !== 'OFFLINE'
        ) {
          if (showUserFeedback) {
            this.onError?.(error);
          }
          throw error;
        }

        if (attempt < retries) {
          // If offline, wait for the browser to come back online before retrying
          if (error instanceof HttpError && error.code === 'OFFLINE') {
            this.notifyConnectionChange(false);
            logger.warn('Device is offline, waiting for connection before retry', {
              path,
              attempt,
              maxRetries: retries,
            });
            await this.waitForOnline();
            this.notifyConnectionChange(true);
          } else {
            // Standard exponential backoff for retryable server errors
            const delayMs = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
            logger.warn(`Request failed, retrying in ${delayMs}ms`, {
              path,
              attempt,
              maxRetries: retries,
            });
            await new Promise((resolve) => setTimeout(resolve, delayMs));
          }
        }
      }
    }

    // All retries exhausted
    if (lastError instanceof HttpError) {
      if (showUserFeedback) {
        this.onError?.(lastError);
      }
      throw lastError;
    }

    throw lastError || new Error(`Failed to ${method} ${path}`);
  }

  private async performRequest<T>(
    url: string,
    method: string,
    body: unknown,
    authenticated: boolean,
    timeout: number,
    customHeaders: Record<string, string>,
    tokenKey: string
  ): Promise<{ status: number; data: T }> {
    const headers: Record<string, string> = { ...customHeaders };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (authenticated) {
      const token = localStorage.getItem(tokenKey);
      if (!token) {
        throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication token not found');
      }
      headers.Authorization = `Bearer ${token}`;
    }

    this.onRequest?.(method, url);
    logger.debug(`${method} ${url}`, { headers });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const contentType = response.headers.get('content-type');
        let errorData: ApiErrorResponse | null = null;

        if (contentType?.includes('application/json')) {
          try {
            const envelope = (await response.json()) as ApiResponseEnvelope<unknown>;
            const error = envelope.errors?.[0];
            if (error) {
              errorData = error;
            }
          } catch {
            // JSON parse failed, use default error
          }
        }

        throw new HttpError(
          response.status,
          errorData?.code || this.statusToErrorCode(response.status),
          errorData?.message || `${method} ${url} failed with status ${response.status}`,
          errorData?.details
        );
      }

      const contentType = response.headers.get('content-type');

      if (!contentType?.includes('application/json')) {
        return { status: response.status, data: null as T };
      }

      const envelope = (await response.json()) as ApiResponseEnvelope<T>;

      if (envelope.errors?.length) {
        const error = envelope.errors[0];
        throw new HttpError(response.status, error.code, error.message, error.details);
      }

      return { status: response.status, data: envelope.data as T };
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof HttpError) {
        throw error;
      }

      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new HttpError(408, 'REQUEST_TIMEOUT', `Request timeout after ${timeout}ms`);
      }

      if (error instanceof TypeError && error.message.includes('Failed to fetch')) {
        throw new HttpError(0, 'NETWORK_ERROR', 'Network error or CORS issue');
      }

      throw new HttpError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
    }
  }

  private isRetryable(status: number): boolean {
    return status === 408 || status === 429 || status >= 500;
  }

  private statusToErrorCode(status: number): string {
    const codes: Record<number, string> = {
      400: 'BAD_REQUEST',
      401: 'UNAUTHORIZED',
      403: 'FORBIDDEN',
      404: 'NOT_FOUND',
      409: 'CONFLICT',
      422: 'UNPROCESSABLE_ENTITY',
      429: 'RATE_LIMITED',
      500: 'INTERNAL_SERVER_ERROR',
      502: 'BAD_GATEWAY',
      503: 'SERVICE_UNAVAILABLE',
      504: 'GATEWAY_TIMEOUT',
    };
    return codes[status] || 'UNKNOWN_ERROR';
  }
}

// Export singleton instance
export const httpClient = new HttpClient({
  baseUrl: env.VITE_API_BASE_URL,
  timeout: 30000,
  retryAttempts: 3,
  onError: (error) => {
    logger.error('HTTP request failed', {
      status: error.status,
      code: error.code,
      message: error.message,
    });
  },
});

export default httpClient;