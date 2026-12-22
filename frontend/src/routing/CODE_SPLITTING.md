# Route-Level Code Splitting — Issue #2197

## Overview

This document describes the **route-level code splitting** implementation using React's `React.lazy()` and `Suspense` boundaries to improve initial bundle size and page load performance.

## Architecture

### Components

1. **React.lazy() Pages** (`domains/*.tsx`)
   - Each page component is lazily loaded via `React.lazy()`
   - Imported only when the route is first accessed
   - Significantly reduces initial bundle size

2. **Suspense Boundaries**
   - App-level boundary in `App.tsx` (wraps lazy `AppRouter`)
   - Route-level boundary in `AppRouter.tsx` (wraps each lazy page)
   - Both use the same `RouteLoadingFallback` for consistent UX

3. **RouteLoadingFallback** (`RouteLoadingFallback.tsx`)
   - Skeleton UI shown while chunk is loading
   - Accessible with `role="status"` and `aria-label`
   - Consistent experience across all lazy-loaded routes

## Implementation Details

### Lazy-Loaded Route Configuration

```tsx
// routing/domains/core.tsx
import { lazy } from 'react';

const HomePage = lazy(() => import('../../pages/HomePage'));
const DashboardPage = lazy(() => import('../../pages/DashboardPage'));

export const coreRoutes: RouteConfig[] = [
  {
    path: ROUTES.HOME,
    component: HomePage,  // Lazy-loaded component
    protected: false,
  },
  {
    path: ROUTES.DASHBOARD,
    component: DashboardPage,  // Lazy-loaded component
    protected: true,
  },
];
```

### App-Level Suspense Boundary

```tsx
// App.tsx
export default function App() {
  useDeepLink();

  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <AppRouter />
    </Suspense>
  );
}
```

### Route-Level Suspense Boundaries

```tsx
// routing/AppRouter.tsx
export function AppRouter() {
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        {routeConfig.map((route) => (
          <Route key={route.path} path={route.path} element={/* ... */} />
        ))}
      </Routes>
    </Suspense>
  );
}
```

### Error Boundaries

Each route is wrapped in a `RouteBoundary` (error boundary) to isolate render errors:

```tsx
// routing/AppRouter.tsx
element = (
  <RouteBoundary>
    <Suspense fallback={<RouteLoadingFallback />}>
      <Component />
    </Suspense>
  </RouteBoundary>
);
```

## Performance Impact

### Bundle Size Reduction

Target: **-20% reduction** in initial bundle size

Before code splitting:
- All pages bundled together
- Initial bundle size: ~500KB (example)

After code splitting:
- Initial bundle: ~400KB (core pages only)
- Domain-specific bundles loaded on-demand:
  - `savings-*.js`: ~80KB
  - `governance-*.js`: ~60KB
  - `wallet-*.js`: ~50KB
  - `admin-*.js`: ~40KB

### Chunk Loading Timeline

1. **Initial page load** (~2s)
   - Downloads main bundle + AppRouter chunk
   - Shows skeleton fallback during chunk load

2. **Route navigation** (~1-2s)
   - User navigates to new route
   - Lazy chunk downloads in background
   - Skeleton shown while loading
   - Page renders when chunk ready

## Measurement

### Browser DevTools

1. **Network Tab**
   - Filter by `js` to see chunk requests
   - Monitor sizes of `*.js` files
   - Track load times and waterfall

2. **Performance Tab**
   - Record page load with performance profiler
   - Look for `dynamicImport` entries
   - Check for smooth transitions

3. **Coverage Tab** (Lighthouse)
   - Run audit to identify unused code
   - Code splitting should minimize unused JS

### CLI Tools

```bash
# Analyze bundle size
npm run build
npm run analyze  # or webpack-bundle-analyzer

# Measure performance
npm run lighthouse

# Check chunk sizes
npx webpack-cli analyze
```

## Chunk Load Errors

When a chunk fails to load (network error, 404, etc.):

1. **User sees error** (via error boundary)
2. **Error boundary catches it**
3. **Logs to logger and optionally Sentry**
4. **Shows retry UI**
5. **Page reload triggers fresh chunk download**

### Detection

The error boundary detects chunk load errors by pattern:
- `ChunkLoadError`
- `Loading chunk failed`
- `Failed to fetch dynamically imported module`
- `Importing a module script failed`

## Configuration

### Webpack/Vite Output Naming

Vite (default for Stellar-Save):
```js
// vite.config.ts
export default {
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'savings-domain': ['./src/pages/savings/*'],
          'governance-domain': ['./src/pages/governance/*'],
          'wallet-domain': ['./src/pages/wallet/*'],
          'admin-domain': ['./src/pages/admin/*'],
        },
      },
    },
  },
};
```

### Dynamic Import Options

```ts
// Advanced: custom chunk naming
const HomePage = lazy(() =>
  import(/* webpackChunkName: "home" */ '../../pages/HomePage')
);

// Prefetch (optional optimization)
const expensivePage = lazy(() =>
  import(
    /* webpackChunkName: "expensive" */
    /* webpackPrefetch: true */
    '../../pages/ExpensivePage'
  )
);
```

## Best Practices

✅ **DO:**
- Lazy load route pages (already implemented)
- Use `RouteLoadingFallback` for consistent UX
- Wrap routes in error boundaries
- Test chunk load errors
- Monitor bundle size in CI/CD
- Document routes by domain

❌ **DON'T:**
- Lazy load frequently-used shared components
- Create excessive number of chunks (increases overhead)
- Forget error handling for chunk loads
- Lazy load pages in critical path without testing

## Testing

### Unit Tests
```tsx
import { render, screen, waitFor } from '@testing-library/react';

describe('Lazy Route Loading', () => {
  it('should show loading fallback while chunk loads', async () => {
    render(<AppRouter />);
    // Initially shows skeleton
    expect(screen.getByRole('status', { name: /Loading page/i })).toBeInTheDocument();
  });

  it('should render page after chunk loads', async () => {
    render(<AppRouter />);
    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
    // Page now visible
  });
});
```

### E2E Tests
```ts
// playwright.config.ts
test('should lazy load pages on navigation', async ({ page }) => {
  await page.goto('/');
  await page.click('[href="/dashboard"]');
  
  // Monitor network requests for chunk load
  const chunkRequest = await page.waitForEvent('request', request => 
    request.url().includes('.js') && request.url().includes('dashboard')
  );
  
  expect(chunkRequest.url()).toContain('.js');
});
```

## Browser Support

- ✅ Chrome/Edge 68+ (ES2019 dynamic import)
- ✅ Firefox 67+
- ✅ Safari 11.1+
- ✅ iOS Safari 11.3+
- ✅ Android 10+

For older browsers, consider using `@babel/plugin-syntax-dynamic-import` with transpilation.

## Related Issues

- #2194: Consolidate duplicate wallet connection logic
- #2195: Normalize global state management
- #2196: Introduce React error boundaries per route

## References

- [React.lazy Documentation](https://react.dev/reference/react/lazy)
- [React Suspense](https://react.dev/reference/react/Suspense)
- [Web Vitals for Code Splitting](https://web.dev/code-splitting-with-es2015-modules/)
- [Dynamic Import Specification](https://github.com/tc39/proposal-dynamic-import)

## Monitoring

Add to your monitoring dashboard:

- **Initial bundle size** (target: <400KB gzipped)
- **Lazy chunk size** (target: <100KB each)
- **Page load time** (target: <3s for first meaningful paint)
- **Chunk load errors** (target: <1%)
- **User experience** (Core Web Vitals)
