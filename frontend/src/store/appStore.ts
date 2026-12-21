/**
 * AppStore — Normalized Global State Management
 * 
 * Issue #2195: Normalize global state management
 * 
 * Central singleton store for all application state using React's useSyncExternalStore.
 * This provides a single source of truth without context provider hell.
 * 
 * Features:
 * - Single AppStore instance for entire app
 * - useSyncExternalStore pattern for optimal performance
 * - Selector-based subscriptions (components only re-render when selected state changes)
 * - Type-safe state management
 * - localStorage persistence for theme preferences
 * - Zero external dependencies beyond React
 * 
 * Usage:
 * 
 * ```tsx
 * // In components
 * import { useAppStore } from './store/appStore';
 * 
 * function MyComponent() {
 *   const themeMode = useAppStore(state => state.themeMode);
 *   return <div>Current theme: {themeMode}</div>;
 * }
 * 
 * // Direct access
 * import { appStore } from './store/appStore';
 * 
 * appStore.setState({ themeMode: 'dark' });
 * const currentState = appStore.getSnapshot();
 * ```
 * 
 * Benefits over context-based approach:
 * - No redundant Context.Provider wrappers
 * - No "drilling" of values through the component tree
 * - Better performance (selector-based re-renders)
 * - Simpler testing
 * - Predictable state mutations
 */

import { useSyncExternalStore } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface AppStoreState {
  themeMode: ThemeMode;
}

type AppStoreListener = () => void;

/**
 * Core AppStore implementation using the useSyncExternalStore protocol.
 * 
 * This class can be used directly for testing or in non-React contexts,
 * but should typically be accessed via the useAppStore hook from React components.
 */
export class AppStore {
  private state: AppStoreState;
  private readonly listeners = new Set<AppStoreListener>();

  constructor(initialState: AppStoreState) {
    this.state = initialState;
  }

  /**
   * Get current state snapshot.
   * Safe to call from anywhere (React components, event handlers, services, etc).
   */
  getSnapshot = (): AppStoreState => this.state;

  /**
   * Subscribe to state changes.
   * Returns an unsubscribe function.
   * 
   * @param listener Called whenever state changes (after setState)
   * @returns Function to unsubscribe this listener
   */
  subscribe = (listener: AppStoreListener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Update state with partial updates.
   * Only notifies subscribers if at least one value actually changed.
   * 
   * @param partial Partial state update (spread merged with existing state)
   */
  setState = (partial: Partial<AppStoreState>): void => {
    const nextState = { ...this.state, ...partial };
    if (
      Object.keys(partial).every(
        (key) => this.state[key as keyof AppStoreState] === nextState[key as keyof AppStoreState]
      )
    ) {
      return; // No changes, don't notify
    }
    this.state = nextState;
    this.listeners.forEach((listener) => listener());
  };
}

/**
 * Read the user's preferred theme mode from localStorage if available.
 * Falls back to 'system' if unavailable or invalid.
 */
function readStoredThemeMode(): ThemeMode {
  try {
    const stored = localStorage.getItem('stellar-save-theme');
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
  } catch {
    // localStorage unavailable (SSR / private browsing)
  }
  return 'system';
}

/**
 * Global singleton AppStore instance.
 * Initialized with persisted theme preference from localStorage.
 */
export const appStore = new AppStore({
  themeMode: readStoredThemeMode(),
});

/**
 * Hook to use AppStore state in React components.
 * 
 * Uses React's useSyncExternalStore for optimal performance:
 * - Automatically manages subscription lifecycle
 * - Components only re-render if their selected state changes
 * - Works with server-side rendering
 * 
 * @param selector Function to select a slice of state
 * @returns Selected state value
 * 
 * @example
 * // Get theme mode
 * const themeMode = useAppStore(state => state.themeMode);
 * 
 * // Get multiple properties
 * const { themeMode } = useAppStore(state => ({ 
 *   themeMode: state.themeMode 
 * }));
 * 
 * // With dependencies in custom hooks
 * function useMyFeature() {
 *   const themeMode = useAppStore(state => state.themeMode);
 *   return { themeMode };
 * }
 */
export function useAppStore<T>(selector: (state: AppStoreState) => T): T {
  return useSyncExternalStore(
    appStore.subscribe,
    () => selector(appStore.getSnapshot()),
    () => selector(appStore.getSnapshot())
  );
}
