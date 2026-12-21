# Frontend State Management — Issue #2195

## Overview

This directory contains the **normalized global state management** for the Stellar-Save frontend application.

### Pattern: Single Store with `useSyncExternalStore`

We use React's `useSyncExternalStore` hook to manage global state without additional dependencies like Redux or Zustand. This pattern provides:

- **Single source of truth** for app-wide state
- **No context provider hell** with multiple scattered contexts
- **Predictable state updates** through explicit mutation methods
- **Type-safe** with full TypeScript support
- **Minimal re-renders** via selector-based subscriptions

## Architecture

### Core Concepts

1. **AppStore** (`appStore.ts`)
   - Central singleton store for all application state
   - Implements `useSyncExternalStore` protocol
   - Manages theme mode, user preferences, and global app state
   - Persists state to localStorage

2. **State Selectors**
   - Use `useAppStore()` with a selector function to subscribe to specific parts of state
   - Components only re-render when their selected state changes
   - Example: `useAppStore(state => state.themeMode)`

3. **Provider Pattern**
   - `AppThemeProvider` wraps the application and provides theme context
   - Bridges between the store (via `useAppStore`) and existing context consumers
   - Can be gradually refactored as more consumers migrate to `useAppStore`

## Migration Guide

### Before (Context-based)
```tsx
import { useThemeMode } from '../context/ThemeContext';

function MyComponent() {
  const { mode, setMode } = useThemeMode();
  return <button onClick={() => setMode('dark')}>Set Dark</button>;
}
```

### After (Store-based)
```tsx
import { useAppStore } from '../store/appStore';

function MyComponent() {
  const mode = useAppStore(state => state.themeMode);
  const setMode = (mode) => appStore.setState({ themeMode: mode });
  return <button onClick={() => setMode('dark')}>Set Dark</button>;
}
```

## Usage Examples

### Reading State
```tsx
// Get specific slice
const themeMode = useAppStore(state => state.themeMode);

// Get multiple properties
const { themeMode } = useAppStore(state => ({ 
  themeMode: state.themeMode 
}));
```

### Updating State
```tsx
import { appStore } from '../store/appStore';

// Direct update
appStore.setState({ themeMode: 'dark' });

// Conditional update
const current = appStore.getSnapshot().themeMode;
appStore.setState({ 
  themeMode: current === 'dark' ? 'light' : 'dark' 
});
```

### In Actions/Services
```tsx
export function changeTheme(mode: ThemeMode) {
  appStore.setState({ themeMode: mode });
  // Track event, etc.
}
```

## Benefits Over Previous Pattern

✅ **No Context Duplication**
- Single AppStore handles all global state
- No redundant context providers wrapping the app

✅ **Optimal Performance**
- Selector-based subscriptions prevent unnecessary re-renders
- Only components that care about state changes re-render

✅ **Developer Experience**
- Simple, predictable API
- Easy to test (just call `appStore.getSnapshot()` or `appStore.setState()`)
- TypeScript support with full intellisense

✅ **Scalability**
- Easy to add new state properties to `AppStoreState`
- Clear ownership of which parts of state correspond to which features

## Testing

### Unit Tests
```tsx
import { appStore } from '../store/appStore';

describe('appStore', () => {
  it('should update theme mode', () => {
    appStore.setState({ themeMode: 'dark' });
    expect(appStore.getSnapshot().themeMode).toBe('dark');
  });

  it('should notify subscribers on state change', () => {
    const listener = vi.fn();
    const unsubscribe = appStore.subscribe(listener);
    
    appStore.setState({ themeMode: 'light' });
    expect(listener).toHaveBeenCalled();
    
    unsubscribe();
    appStore.setState({ themeMode: 'dark' });
    expect(listener).toHaveBeenCalledOnce(); // Not called again
  });
});
```

### Component Tests
```tsx
import { renderHook } from '@testing-library/react';
import { useAppStore } from '../store/appStore';

describe('useAppStore', () => {
  it('should return current state via selector', () => {
    const { result } = renderHook(() => 
      useAppStore(state => state.themeMode)
    );
    expect(result.current).toBe('system');
  });
});
```

## Future Enhancements

- [ ] Add Redux DevTools integration for time-travel debugging
- [ ] Implement undo/redo via state history
- [ ] Add middleware for logging and analytics tracking
- [ ] Consider hydration from server-side state

## Related Issues

- #2194: Consolidate duplicate wallet connection logic into one hook
- #2196: Introduce React error boundaries per route
- #2197: Route-level code splitting with React.lazy

## References

- [useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore)
- [Valtio](https://github.com/pmndrs/valtio) (similar pattern)
- [Zustand](https://github.com/pmndrs/zustand) (alternative store pattern)
