/**
 * In-memory mock for `expo-secure-store` used in mobile unit tests.
 */

export const WHEN_UNLOCKED = 1;
export const AFTER_FIRST_UNLOCK = 2;

const store = new Map<string, string>();
const recordedOptions = new Map<string, Record<string, unknown> | undefined>();

export async function setItemAsync(
  key: string,
  value: string,
  options?: Record<string, unknown>
): Promise<void> {
  store.set(key, value);
  recordedOptions.set(key, options);
}

export async function getItemAsync(key: string): Promise<string | null> {
  return store.get(key) ?? null;
}

export async function deleteItemAsync(key: string): Promise<void> {
  store.delete(key);
  recordedOptions.delete(key);
}

export function __getRecordedOptions(key: string): Record<string, unknown> | undefined {
  return recordedOptions.get(key);
}

export function __reset(): void {
  store.clear();
  recordedOptions.clear();
}
