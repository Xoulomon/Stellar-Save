import { env } from '../lib/env';
import { logger } from '../utils/logger';

export interface ApiResponseEnvelope<T> {
  data: T | null;
  meta?: Record<string, unknown>;
  errors?: Array<{
    code: string;
    message: string;
    details?: Record<string, unknown>;
  }>;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  authenticated?: boolean;
  errorLabel?: string;
  acceptedStatuses?: number[];
  tokenKey?: string;
  /** Number of retries on transient failure (default 3) */
  retries?: number;
}

export const API_BASE_URL = env.VITE_API_BASE_URL;

// Connection status callbacks for UI feedback
type ConnectionCallback = (online: boolean) => void;
const connectionCallbacks: Set<ConnectionCallback> = new Set();

/**
 * Subscribe to connection status changes.
 * Returns an unsubscribe function.
 */
export function onConnectionChange(callback: ConnectionCallback): () => void {
  connectionCallbacks.add(callback);
  return () => connectionCallbacks.delete(callback);
}

function notifyConnectionChange(online: boolean): void {
  connectionCallbacks.forEach((cb) => cb(online));
}

/**
 * Proactively check if the browser reports offline.
 */
function checkOnline(): void {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    notifyConnectionChange(false);
    throw new Error('OFFLINE: You appear to be offline. Please check your connection.');
  }
}

/**
 * Wait for the browser to come back online, with polling.
 */
function waitForOnline(checkInterval = 2000): Promise<void> {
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
    const intervalId = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        clearInterval(intervalId);
        window.removeEventListener('online', handleOnline);
        resolve();
      }
    }, checkInterval);
  });
}

/**
 * Get current connection status
 */
export function getConnectionStatus(): 'online' | 'offline' | 'unknown' {
  if (typeof navigator === 'undefined') return 'unknown';
  return navigator.onLine ? 'online' : 'offline';
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    authenticated = false,
    errorLabel,
    acceptedStatuses = [],
    tokenKey = 'auth_token',
    retries = 1,
  } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  if (authenticated) {
    const token = localStorage.getItem(tokenKey);
    if (!token) throw new Error('Authentication required');
    headers.Authorization = `Bearer ${token}`;
  }

  const url = `${API_BASE_URL}${path}`;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      // Proactive offline check
      checkOnline();

      const response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });

      if (acceptedStatuses.includes(response.status)) return null as T;

      if (!response.ok) {
        throw new Error(
          errorLabel
            ? `Failed to ${errorLabel}: ${response.statusText}`
            : `Request failed: ${response.statusText}`
        );
      }

      const envelope = (await response.json()) as ApiResponseEnvelope<T>;
      if (envelope.errors?.length) throw new Error(envelope.errors[0].message);

      return envelope.data as T;
    } catch (error) {
      lastError = error as Error;

      // If offline, notify listeners and wait for online before retrying
      if (
        error instanceof Error &&
        error.message.startsWith('OFFLINE:')
      ) {
        notifyConnectionChange(false);
        if (attempt < retries) {
          logger.warn('Device is offline, waiting for connection before retry', {
            path,
            attempt,
            maxRetries: retries,
          });
          await waitForOnline();
          notifyConnectionChange(true);
        }
        continue;
      }

      // For non-offline transient errors, use exponential backoff
      if (attempt < retries) {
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

  throw lastError || new Error(`Failed to ${method} ${path}`);
}