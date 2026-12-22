import { config } from './config';
import { logger } from './logger';

/**
 * Push Provider abstraction (Issue #1872)
 *
 * Single module that talks to push SDKs. Both notification services route
 * through this interface so provider selection and sending logic live in one
 * place. When credentials are missing the no-op provider is selected and a
 * single warning is logged.
 */

export interface PushPayload {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface PushProvider {
  readonly name: string;
  send(deviceToken: string, payload: PushPayload): Promise<string>;
  sendBatch(deviceTokens: string[], payload: PushPayload): Promise<string[]>;
  invalidateToken(deviceToken: string): Promise<void>;
}

/**
 * Minimal notification-provider surface that the notification service depends
 * on. `PushProvider` adapters are bridged to this shape via
 * `createPushNotificationProvider` so the service never talks to push SDKs
 * directly.
 */
export interface PushNotificationProvider {
  readonly name: string;
  send(deviceToken: string, payload: PushPayload): Promise<string>;
  sendBatch(deviceTokens: string[], payload: PushPayload): Promise<string[]>;
  invalidateToken(deviceToken: string): Promise<void>;
}

/**
 * Adapt any `PushProvider` implementation (Firebase, OneSignal, Noop, or a
 * fake in tests) to the notification provider interface without altering its
 * behavior.
 */
export function createPushNotificationProvider(
  provider: PushProvider
): PushNotificationProvider {
  return {
    name: provider.name,
    send: (deviceToken, payload) => provider.send(deviceToken, payload),
    sendBatch: (deviceTokens, payload) => provider.sendBatch(deviceTokens, payload),
    invalidateToken: (deviceToken) => provider.invalidateToken(deviceToken),
  };
}

export interface PushProviderConfig {
  firebase?: { projectId?: string; serviceAccount?: string };
  oneSignal?: { appId?: string; apiKey?: string };
}

export interface PushProviderLogger {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
  debug: (...args: unknown[]) => void;
}

function generateMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export class FirebasePushProvider implements PushProvider {
  readonly name = 'firebase';

  constructor(
    private readonly projectId: string,
    private readonly serviceAccount: Record<string, unknown>,
    private readonly log: PushProviderLogger = logger
  ) {}

  async send(deviceToken: string, payload: PushPayload): Promise<string> {
    // TODO(#2306): integrate Firebase Admin SDK when credentials are provisioned.
    this.log.info('Firebase message would be sent', { deviceToken, payload });
    return generateMessageId('firebase');
  }

  async sendBatch(deviceTokens: string[], payload: PushPayload): Promise<string[]> {
    return Promise.all(deviceTokens.map((token) => this.send(token, payload)));
  }

  async invalidateToken(deviceToken: string): Promise<void> {
    this.log.info('Firebase token invalidated', { deviceToken });
  }
}

export class OneSignalPushProvider implements PushProvider {
  readonly name = 'onesignal';

  constructor(
    private readonly appId: string,
    private readonly apiKey: string,
    private readonly log: PushProviderLogger = logger
  ) {}

  async send(deviceToken: string, payload: PushPayload): Promise<string> {
    // TODO(#2306): integrate OneSignal REST API when credentials are provisioned.
    this.log.info('OneSignal message would be sent', { deviceToken, payload });
    return generateMessageId('onesignal');
  }

  async sendBatch(deviceTokens: string[], payload: PushPayload): Promise<string[]> {
    return Promise.all(deviceTokens.map((token) => this.send(token, payload)));
  }

  async invalidateToken(deviceToken: string): Promise<void> {
    this.log.info('OneSignal token invalidated', { deviceToken });
  }
}

export class NoopPushProvider implements PushProvider {
  readonly name = 'noop';

  constructor(private readonly log: PushProviderLogger = logger) {}

  async send(deviceToken: string, payload: PushPayload): Promise<string> {
    this.log.debug('Noop push provider: message dropped', { deviceToken, payload });
    return 'no-provider';
  }

  async sendBatch(deviceTokens: string[], _payload: PushPayload): Promise<string[]> {
    return deviceTokens.map(() => 'no-provider');
  }

  async invalidateToken(deviceToken: string): Promise<void> {
    this.log.debug('Noop push provider: token invalidation ignored', { deviceToken });
  }
}

/**
 * Select the active push provider from configuration at startup.
 * Logs a single warning when no credentials are present.
 */
export function createPushProvider(
  config: PushProviderConfig,
  log: PushProviderLogger = logger
): PushProvider {
  const firebase = config.firebase;
  if (firebase?.projectId && firebase.serviceAccount) {
    try {
      const serviceAccount = JSON.parse(firebase.serviceAccount);
      return new FirebasePushProvider(firebase.projectId, serviceAccount, log);
    } catch (e) {
      log.error('Failed to parse FIREBASE_SERVICE_ACCOUNT', e);
    }
  }

  const oneSignal = config.oneSignal;
  if (oneSignal?.appId && oneSignal.apiKey) {
    return new OneSignalPushProvider(oneSignal.appId, oneSignal.apiKey, log);
  }

  log.warn('No push provider credentials configured; using no-op push provider');
  return new NoopPushProvider(log);
}

/**
 * Build the push provider configuration from the validated central config.
 * All environment access goes through `config` so missing vars fail fast at startup.
 */
export function getPushProviderConfig(): PushProviderConfig {
  return {
    firebase: {
      projectId: config.FIREBASE_PROJECT_ID,
      serviceAccount: config.FIREBASE_SERVICE_ACCOUNT,
    },
    oneSignal: {
      appId: config.ONESIGNAL_APP_ID,
      apiKey: config.ONESIGNAL_API_KEY,
    },
  };
}

/**
 * Create the active push provider using the validated central configuration.
 */
export function createPushProviderFromConfig(
  log: PushProviderLogger = logger
): PushProvider {
  return createPushProvider(getPushProviderConfig(), log);
}
