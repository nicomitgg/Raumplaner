import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-180.png'],
      manifest: {
        name: 'Raumplaner',
        short_name: 'Raumplaner',
        description: 'Räume in 3D nachbauen, streichen und neu einrichten',
        lang: 'de',
        display: 'standalone',
        start_url: '/',
        background_color: '#eef0ec',
        theme_color: '#eef0ec',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 4_000_000,
        globPatterns: ['**/*.{js,css,html,svg,png,wasm}'],
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
  server: { proxy: { '/api': 'http://localhost:8788' } },
});
