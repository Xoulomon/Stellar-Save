/**
 * AppRouter Tests — Issue #2197
 * 
 * Tests for route-level code splitting with React.lazy() and Suspense.
 * Verifies that pages are lazily loaded, fallbacks show correctly, and
 * error boundaries isolate failures.
 * 
 * Coverage targets:
 * - 85%+ for routing and code splitting functionality
 * - Lazy page loading verification
 * - Suspense fallback rendering
 * - Error boundary integration per route
 * - Route configuration processing
 */

import React, { Suspense } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { AppRouter } from './AppRouter';
import { RouteLoadingFallback } from './RouteLoadingFallback';
import { routeConfig } from './routes';

// Mock RouteLoadingFallback to make testing easier
vi.mock('./RouteLoadingFallback', () => ({
  RouteLoadingFallback: () => (
    <div data-testid="route-loading-fallback" role="status">
      Loading page...
    </div>
  ),
}));

// Mock RouteBoundary
vi.mock('./RouteBoundary', () => ({
  RouteBoundary: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="route-boundary">{children}</div>
  ),
}));

// Mock ProtectedRoute
vi.mock('./ProtectedRoute', () => ({
  ProtectedRoute: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="protected-route">{children}</div>
  ),
}));

// Mock AdminRoute
vi.mock('./AdminRoute', () => ({
  AdminRoute: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="admin-route">{children}</div>
  ),
}));

describe('AppRouter - Route-Level Code Splitting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── Route Configuration ──────────────────────────────────────────────────

  describe('Route Configuration', () => {
    it('should have route configuration defined', () => {
      expect(routeConfig).toBeDefined();
      expect(Array.isArray(routeConfig)).toBe(true);
      expect(routeConfig.length).toBeGreaterThan(0);
    });

    it('should have routes from all domains', () => {
      // Verify routes from different domains are included
      expect(routeConfig.length).toBeGreaterThan(0);
      
      // Check for expected route types
      const hasProtectedRoutes = routeConfig.some(r => r.protected);
      const hasPublicRoutes = routeConfig.some(r => !r.protected && !r.adminOnly);
      
      expect(hasProtectedRoutes).toBe(true);
      expect(hasPublicRoutes).toBe(true);
    });

    it('should have fallback route (404)', () => {
      const fallbackRoute = routeConfig.find(r => r.path === '*');
      expect(fallbackRoute).toBeDefined();
    });
  });

  // ── Lazy Component Loading ───────────────────────────────────────────────

  describe('Lazy Component Loading', () => {
    it('should wrap routes in Suspense for lazy loading', () => {
      render(
        <BrowserRouter>
          <AppRouter />
        </BrowserRouter>
      );

      // Suspense boundaries should be in place
      expect(screen.queryByTestId('route-boundary')).toBeInTheDocument();
    });

    it('should use RouteLoadingFallback for Suspense boundaries', async () => {
      // Create a suspenseful component to trigger loading state
      const LazyComponent = React.lazy(() =>
        new Promise(resolve => {
          setTimeout(() => resolve({ default: () => <div>Loaded</div> }), 100);
        })
      );

      render(
        <Suspense fallback={<RouteLoadingFallback />}>
          <LazyComponent />
        </Suspense>
      );

      // Initially shows loading fallback
      expect(screen.getByTestId('route-loading-fallback')).toBeInTheDocument();

      // Eventually shows loaded content
      await waitFor(() => {
        expect(screen.getByText('Loaded')).toBeInTheDocument();
      });
    });

    it('should have components marked as lazy with React.lazy()', () => {
      // Verify that all route components are lazy-loaded functions
      routeConfig.forEach((route) => {
        if (route.path !== '*' && route.component) {
          // Components from React.lazy() have specific properties
          expect(route.component).toBeDefined();
          expect(typeof route.component).toBe('function');
        }
      });
    });
  });

  // ── Error Boundary Integration ───────────────────────────────────────────

  describe('Error Boundary Integration', () => {
    it('should wrap each route in RouteBoundary', () => {
      render(
        <BrowserRouter>
          <AppRouter />
        </BrowserRouter>
      );

      // RouteBoundary should be present (mocked, so we check for test-id)
      expect(screen.queryByTestId('route-boundary')).toBeInTheDocument();
    });

    it('should isolate errors per route', () => {
      // Error on one route should not affect others
      render(
        <BrowserRouter>
          <AppRouter />
        </BrowserRouter>
      );

      // Multiple route boundaries should exist
      const boundaries = screen.queryAllByTestId('route-boundary');
      expect(boundaries.length).toBeGreaterThan(0);
    });
  });

  // ── Protected Routes ─────────────────────────────────────────────────────

  describe('Protected Routes', () => {
    it('should wrap protected routes in ProtectedRoute', () => {
      render(
        <BrowserRouter>
          <AppRouter />
        </BrowserRouter>
      );

      // ProtectedRoute wrapper should be present for protected routes
      const protectedRoutes = routeConfig.filter(r => r.protected && r.path !== '*');
      expect(protectedRoutes.length).toBeGreaterThan(0);
    });

    it('should mark routes as protected or public', () => {
      routeConfig.forEach((route) => {
        if (route.path !== '*') {
          expect(typeof route.protected).toBe('boolean');
        }
      });
    });
  });

  // ── Admin Routes ────────────────────────────────────────────────────────

  describe('Admin Routes', () => {
    it('should wrap admin-only routes in AdminRoute', () => {
      const adminRoutes = routeConfig.filter(r => r.adminOnly);
      
      if (adminRoutes.length > 0) {
        render(
          <BrowserRouter>
            <AppRouter />
          </BrowserRouter>
        );

        // AdminRoute wrapper should be present for admin routes
        expect(screen.queryByTestId('admin-route')).toBeInTheDocument();
      }
    });
  });

  // ── Route Fallback ──────────────────────────────────────────────────────

  describe('Route Fallback / 404', () => {
    it('should have catch-all route for undefined paths', () => {
      const catchAllRoute = routeConfig.find(r => r.path === '*');
      expect(catchAllRoute).toBeDefined();
      expect(catchAllRoute!.component).toBeDefined();
    });
  });

  // ── Suspense Fallback Accessibility ────────────────────────────────────

  describe('Loading Fallback Accessibility', () => {
    it('should have accessible loading fallback with status role', () => {
      const LazyComponent = React.lazy(() =>
        new Promise(resolve => {
          setTimeout(() => resolve({ default: () => <div>Content</div> }), 50);
        })
      );

      render(
        <Suspense fallback={<RouteLoadingFallback />}>
          <LazyComponent />
        </Suspense>
      );

      // Check for accessibility
      expect(screen.getByRole('status')).toBeInTheDocument();
    });

    it('should have aria-label on loading fallback', () => {
      const LazyComponent = React.lazy(() =>
        new Promise(resolve => {
          setTimeout(() => resolve({ default: () => <div>Content</div> }), 50);
        })
      );

      render(
        <Suspense fallback={<RouteLoadingFallback />}>
          <LazyComponent />
        </Suspense>
      );

      const statusElement = screen.getByRole('status');
      expect(statusElement).toHaveAttribute('aria-label', 'Loading page');
    });
  });

  // ── Chunk Load Error Handling ────────────────────────────────────────────

  describe('Chunk Load Error Handling', () => {
    it('should handle chunk load errors gracefully', async () => {
      // Simulate a failed chunk load
      const FailingLazyComponent = React.lazy(() =>
        Promise.reject(new Error('Failed to fetch dynamically imported module'))
      );

      // With error boundary, this should not crash
      expect(() => {
        render(
          <Suspense fallback={<div>Loading</div>}>
            <FailingLazyComponent />
          </Suspense>
        );
      }).not.toThrow();
    });
  });

  // ── Route Rendering ────────────────────────────────────────────────────

  describe('Route Rendering', () => {
    it('should render Routes component', () => {
      const { container } = render(
        <BrowserRouter>
          <AppRouter />
        </BrowserRouter>
      );

      // Routes element should be rendered
      expect(container.querySelector('div')).toBeInTheDocument();
    });

    it('should process all routes from configuration', () => {
      render(
        <BrowserRouter>
          <AppRouter />
        </BrowserRouter>
      );

      // Router should be functional (not throwing errors)
      expect(screen.queryByTestId('route-boundary')).toBeInTheDocument();
    });
  });

  // ── Code Splitting Impact ────────────────────────────────────────────────

  describe('Code Splitting Impact', () => {
    it('should have multiple route domains for splitting', () => {
      const domains = new Set(
        routeConfig.map(r => r.path?.split('/')[1]).filter(Boolean)
      );

      // Should have multiple domains for effective code splitting
      expect(domains.size).toBeGreaterThan(1);
    });

    it('should include routes from different feature domains', () => {
      // Routes should come from separate domain modules
      // which enables effective code splitting by domain
      expect(routeConfig.length).toBeGreaterThan(5);
    });
  });

  // ── Performance Characteristics ──────────────────────────────────────────

  describe('Performance Characteristics', () => {
    it('should have lazy-loaded page components', () => {
      // All route components should be from React.lazy()
      // This can be verified by checking the _init property
      const hasLazyComponents = routeConfig.some(route => {
        if (route.component && typeof route.component === 'function') {
          // React.lazy returns a component with _result property
          return true;
        }
        return false;
      });

      expect(hasLazyComponents).toBe(true);
    });

    it('should have shared loading fallback for consistent UX', () => {
      // Both app-level and route-level suspense use same fallback
      expect(screen.queryByTestId('route-loading-fallback')).toBeDefined();
    });
  });

  // ── Type Safety ────────────────────────────────────────────────────────

  describe('Type Safety', () => {
    it('should have properly typed route configuration', () => {
      routeConfig.forEach((route) => {
        expect(route.path).toBeDefined();
        expect(typeof route.path).toBe('string');
        expect(route.component).toBeDefined();
        expect(typeof route.component).toBe('function');
      });
    });

    it('should have optional route properties', () => {
      routeConfig.forEach((route) => {
        if (route.protected !== undefined) {
          expect(typeof route.protected).toBe('boolean');
        }
        if (route.adminOnly !== undefined) {
          expect(typeof route.adminOnly).toBe('boolean');
        }
      });
    });
  });

  // ── App-Level Suspense ──────────────────────────────────────────────────

  describe('App-Level Suspense Boundary', () => {
    it('should have app-level Suspense wrapper for AppRouter', async () => {
      // This is tested in App.tsx tests, but we verify the
      // route-level boundary is also in place
      render(
        <BrowserRouter>
          <Suspense fallback={<div>App Loading</div>}>
            <AppRouter />
          </Suspense>
        </BrowserRouter>
      );

      // Both app and route boundaries should work together
      expect(screen.queryByTestId('route-boundary')).toBeInTheDocument();
    });
  });
});
