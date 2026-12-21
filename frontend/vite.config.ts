import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { imagetools } from 'vite-imagetools';
import { visualizer } from 'rollup-plugin-visualizer';

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net/npm/stellar-sdk",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' https://horizon-testnet.stellar.org https://soroban-testnet.stellar.org https://horizon.stellar.org",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'report-uri /api/csp-report',
].join('; ');

const visualGallery = process.env['VITE_VISUAL_GALLERY'] === 'true';
const visualGalleryInput = fileURLToPath(new URL('./visual-gallery.html', import.meta.url));

// https://vite.dev/config/
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Allow imports like: import { formatAmount } from '@shared-utils/formatting'
      '@shared-utils': fileURLToPath(new URL('../packages/shared-utils/src', import.meta.url)),
      // Generated contract event types: import { ... } from '@events-schema/events'
      '@events-schema': fileURLToPath(
        new URL('../packages/events-schema/generated', import.meta.url),
      ),
    },
  },
  plugins: [
    react(),
    imagetools(),
    ...(!visualGallery
      ? [visualizer({ filename: 'dist/stats.html', gzipSize: true, brotliSize: true })]
      : []),
  ],
  // Strip console.log/debug/info calls from production bundles (the logger
  // already gates these at runtime; this guarantees no stray output in builds).
  esbuild:
    process.env.NODE_ENV === 'production'
      ? { pure: ['console.log', 'console.debug', 'console.info'] }
      : {},
  server: {
    headers: {
      'Content-Security-Policy': CSP,
    },
  },
  build: visualGallery
    ? {
        chunkSizeWarningLimit: 500,
        rollupOptions: {
          input: visualGalleryInput,
        },
      }
    : {
        chunkSizeWarningLimit: 100,
        rollupOptions: {
          output: {
            manualChunks: {
              'vendor-react': ['react', 'react-dom', 'react-router-dom'],
              'vendor-mui': ['@mui/material', '@emotion/react', '@emotion/styled'],
              'vendor-stellar': ['@stellar/stellar-sdk', '@stellar/freighter-api'],
              'vendor-i18n': ['i18next', 'react-i18next'],
              'route-analytics': [
                './src/pages/AnalyticsDashboardPage.tsx',
                './src/pages/PlatformAnalyticsDashboard.tsx',
                './src/pages/GroupAnalytics.tsx',
                './src/pages/GroupComparisonPage.tsx',
              ],
              'route-admin': ['./src/pages/FeedbackAdminPage.tsx'],
              'route-charts': ['recharts'],
            },
          },
        },
      },
});
