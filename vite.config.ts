import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// Limits what the page can load or contact, since it holds a GitHub key.
const csp = [
  "default-src 'self'",
  "connect-src 'self' https://api.github.com https://world.openfoodfacts.org https://search.openfoodfacts.org",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  base: '/weightapp/',
  define: {
    __BUILD__: JSON.stringify((process.env.GITHUB_SHA ?? 'local').slice(0, 7)),
  },
  plugins: [
    preact(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      ],
    },
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,json}'],
        globIgnores: ['push-sw.js'],
        importScripts: ['push-sw.js'],
      },
      manifest: {
        name: 'WeightApp',
        short_name: 'WeightApp',
        description: 'Quick food, weight and cost tracking',
        lang: 'en-GB',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#e4ebe6',
        theme_color: '#1f4d3a',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
