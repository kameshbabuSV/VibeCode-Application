import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // Listen on IPv4 loopback. `adb reverse` forwards phone traffic to 127.0.0.1, and Node
  // otherwise binds "localhost" to IPv6 (::1) only, so the phone gets an empty response.
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1', port: 4173 },
  plugins: [
    react(),
    tailwindcss(),
    // Makes the app installable (home-screen icon, full-screen) and usable offline.
    // The service worker is only built for production: test it with `npm run build && npm run preview`.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'KleanAspect',
        short_name: 'KleanAspect',
        description: 'Bills, subscriptions, vehicles, savings and reminders for your household.',
        lang: 'en-IN',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f8fafc',
        theme_color: '#16324f',
        categories: ['finance', 'productivity', 'lifestyle'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        // Client-side routes (/bills, /settings…) open the app shell when offline.
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/\.well-known\//],
        // Reminders arrive as push messages; public/push-sw.js shows them.
        importScripts: ['push-sw.js'],
      },
    }),
  ],
})
