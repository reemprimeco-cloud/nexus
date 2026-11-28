import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * `--mode public` (npm run build:public) is the publicly hosted demo: the
 * full company lockup used on the sign-in page is left out of the bundle.
 * The header emblem (shown after sign-in) is kept.
 */
const omitLogoArtwork: Plugin = {
  name: 'nexus:omit-logo-artwork',
  enforce: 'pre',
  load(id) {
    return /kgoc-logo-full\.(png|svg|webp)/.test(id) ? 'export default "";' : null;
  },
};

export default defineConfig(({ mode }) => ({
  plugins: [
    ...(mode === 'public' ? [omitLogoArtwork] : []),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'NEXUS — Pipeline Corrosion Early Warning',
        short_name: 'NEXUS',
        description:
          'Offline-first corrosion monitoring, early-warning alerts and inhibitor dosing for remote pipeline circuits. Demo build — synthetic data.',
        lang: 'ar',
        dir: 'rtl',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#0B1220',
        background_color: '#0B1220',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Whole app shell + bundled seed generator + fonts are precached: the
        // app opens and runs with the network off.
        globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2,ttf}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // Street-map tiles: keep every tile that has been viewed or saved, so
        // the technician's map still shows streets with the network off.
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/tile\.openstreetmap\.org\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'nexus-map-tiles',
              expiration: { maxEntries: 2000, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
}));
