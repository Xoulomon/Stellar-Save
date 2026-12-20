/**
 * Configurable mock for `expo-local-authentication` used in mobile unit tests.
 */

export enum AuthenticationType {
  FINGERPRINT = 1,
  FACIAL_RECOGNITION = 2,
  IRIS = 3,
}

export interface LocalAuthenticationResult {
  success: boolean;
  error?: string;
}

export interface LocalAuthenticationOptions {
  promptMessage?: string;
  fallbackLabel?: string;
  disableDeviceFallback?: boolean;
}

interface MockState {
  hasHardware: boolean;
  isEnrolled: boolean;
  supportedTypes: AuthenticationType[];
  authResult: LocalAuthenticationResult;
  shouldThrow: Error | null;
  lastOptions: LocalAuthenticationOptions | null;
}

const state: MockState = {
  hasHardware: true,
  isEnrolled: true,
  supportedTypes: [AuthenticationType.FACIAL_RECOGNITION, AuthenticationType.FINGERPRINT],
  authResult: { success: true },
  shouldThrow: null,
  lastOptions: null,
};

export async function hasHardwareAsync(): Promise<boolean> {
  return state.hasHardware;
}

export async function isEnrolledAsync(): Promise<boolean> {
  return state.isEnrolled;
}

export async function supportedAuthenticationTypesAsync(): Promise<AuthenticationType[]> {
  return [...state.supportedTypes];
}

export async function authenticateAsync(
  options?: LocalAuthenticationOptions
): Promise<LocalAuthenticationResult> {
  state.lastOptions = options ?? null;
  if (state.shouldThrow) {
    throw state.shouldThrow;
  }
  return { ...state.authResult };
}

export function __configure(partial: Partial<MockState>): void {
  Object.assign(state, partial);
}

export function __getLastOptions(): LocalAuthenticationOptions | null {
  return state.lastOptions;
}

export function __reset(): void {
  state.hasHardware = true;
  state.isEnrolled = true;
  state.supportedTypes = [AuthenticationType.FACIAL_RECOGNITION, AuthenticationType.FINGERPRINT];
  state.authResult = { success: true };
  state.shouldThrow = null;
  state.lastOptions = null;
}
