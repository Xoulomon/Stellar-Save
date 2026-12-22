/**
 * Mock for `expo-linking` used in mobile unit tests.
 */

let openUrlError: unknown = null;
const openedUrls: string[] = [];

export async function openURL(url: string): Promise<boolean> {
  openedUrls.push(url);
  if (openUrlError !== null) {
    throw openUrlError;
  }
  return true;
}

export function parse(url: string): { queryParams: Record<string, string> } {
  const queryParams: Record<string, string> = {};
  const queryIndex = url.indexOf('?');
  if (queryIndex !== -1) {
    const searchParams = new URLSearchParams(url.slice(queryIndex + 1));
    searchParams.forEach((value, key) => {
      queryParams[key] = value;
    });
  }
  return { queryParams };
}

export function createURL(path: string): string {
  return `stellarsave://${path}`;
}

export function __setOpenUrlError(error: unknown): void {
  openUrlError = error;
}

export function __getOpenedUrls(): string[] {
  return [...openedUrls];
}

export function __reset(): void {
  openUrlError = null;
  openedUrls.length = 0;
}
