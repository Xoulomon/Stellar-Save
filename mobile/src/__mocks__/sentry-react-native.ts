/**
 * Mock for `@sentry/react-native` used in mobile unit tests.
 */

export let isInitialized = false;

export const initCalls: Record<string, unknown>[] = [];
export const capturedExceptions: Array<{ error: unknown; context?: Record<string, unknown> }> = [];

let throwOnInit = false;
let throwOnCapture = false;

export function init(options: Record<string, unknown>): void {
  if (throwOnInit) {
    throw new Error('Mock Sentry init failure');
  }
  initCalls.push(options);
  isInitialized = true;
}

export function captureException(error: unknown, context?: Record<string, unknown>): void {
  if (throwOnCapture) {
    throw new Error('Mock Sentry capture failure');
  }
  capturedExceptions.push({ error, context });
}

export function __setFailures(opts: { init?: boolean; capture?: boolean }): void {
  throwOnInit = Boolean(opts.init);
  throwOnCapture = Boolean(opts.capture);
}

export function __reset(): void {
  isInitialized = false;
  initCalls.length = 0;
  capturedExceptions.length = 0;
  throwOnInit = false;
  throwOnCapture = false;
}
