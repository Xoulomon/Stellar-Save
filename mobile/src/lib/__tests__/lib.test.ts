import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as SentryMockType from '../../__mocks__/sentry-react-native';

interface GlobalWithErrorUtils {
  __DEV__?: boolean;
  ErrorUtils?: {
    getGlobalHandler?: () => ((error: Error, isFatal?: boolean) => void) | undefined;
    setGlobalHandler?: (handler: (error: Error, isFatal?: boolean) => void) => void;
    __sentryWrapped?: boolean;
  };
}

async function loadSentryMock(): Promise<typeof SentryMockType> {
  return (await import('../../__mocks__/sentry-react-native')) as typeof SentryMockType;
}

describe('mobile lib helpers', () => {
  const g = globalThis as GlobalWithErrorUtils;

  beforeEach(() => {
    vi.resetModules();
    delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    delete process.env.EXPO_PUBLIC_APP_ENV;
    delete process.env.EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE;
    delete process.env.EXPO_PUBLIC_MAESTRO_TESTING;
    delete g.__DEV__;
    delete g.ErrorUtils;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('maestroTestMode', () => {
    it('is true only when __DEV__ is true and EXPO_PUBLIC_MAESTRO_TESTING is "true"', async () => {
      g.__DEV__ = true;
      process.env.EXPO_PUBLIC_MAESTRO_TESTING = 'true';
      expect((await import('../maestroTestMode')).MAESTRO_TEST_MODE).toBe(true);

      vi.resetModules();
      g.__DEV__ = false;
      process.env.EXPO_PUBLIC_MAESTRO_TESTING = 'true';
      expect((await import('../maestroTestMode')).MAESTRO_TEST_MODE).toBe(false);

      vi.resetModules();
      g.__DEV__ = true;
      process.env.EXPO_PUBLIC_MAESTRO_TESTING = 'false';
      expect((await import('../maestroTestMode')).MAESTRO_TEST_MODE).toBe(false);
    });
  });

  describe('sentry', () => {
    it('is a no-op when EXPO_PUBLIC_SENTRY_DSN is unset', async () => {
      const SentryMock = await loadSentryMock();
      SentryMock.__reset();

      const { initSentry, captureMobileException } = await import('../sentry');
      await initSentry();
      await captureMobileException(new Error('ignored'));

      expect(SentryMock.initCalls).toHaveLength(0);
      expect(SentryMock.capturedExceptions).toHaveLength(0);
    });

    it('initializes Sentry once and wraps React Native ErrorUtils global handler', async () => {
      process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@sentry.example.com/1';
      process.env.EXPO_PUBLIC_APP_ENV = 'staging';
      process.env.EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE = '0.25';

      const originalHandler = vi.fn();
      let activeHandler: ((error: Error, isFatal?: boolean) => void) | undefined = originalHandler;
      g.ErrorUtils = {
        getGlobalHandler: () => activeHandler,
        setGlobalHandler: (next) => {
          activeHandler = next;
        },
      };

      const SentryMock = await loadSentryMock();
      SentryMock.__reset();

      const { initSentry } = await import('../sentry');
      await initSentry();
      await initSentry(); // second call should be idempotent

      expect(SentryMock.initCalls).toHaveLength(1);
      expect(SentryMock.initCalls[0]).toEqual({
        dsn: 'https://public@sentry.example.com/1',
        environment: 'staging',
        tracesSampleRate: 0.25,
        enableAutoSessionTracking: true,
      });
      expect(g.ErrorUtils.__sentryWrapped).toBe(true);

      const crash = new Error('unhandled native crash');
      activeHandler?.(crash, true);
      expect(SentryMock.capturedExceptions).toEqual([
        { error: crash, context: { extra: { isFatal: true } } },
      ]);
      expect(originalHandler).toHaveBeenCalledWith(crash, true);
    });

    it('auto-initializes Sentry when captureMobileException is called first', async () => {
      process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@sentry.example.com/2';
      const SentryMock = await loadSentryMock();
      SentryMock.__reset();

      const { captureMobileException } = await import('../sentry');

      const boom = new Error('payment failed');
      await captureMobileException(boom, { groupId: '7' });

      expect(SentryMock.initCalls).toHaveLength(1);
      expect(SentryMock.capturedExceptions).toEqual([
        { error: boom, context: { extra: { groupId: '7' } } },
      ]);
    });

    it('swallows Sentry init and capture errors without breaking app execution', async () => {
      process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://public@sentry.example.com/3';
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const SentryMock = await loadSentryMock();
      SentryMock.__reset();
      SentryMock.__setFailures({ init: true, capture: true });

      const { initSentry, captureMobileException } = await import('../sentry');
      await expect(initSentry()).resolves.toBeUndefined();
      await expect(captureMobileException(new Error('fail'))).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalled();
    });
  });
});
