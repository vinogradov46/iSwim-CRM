import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Приложение для родителей: отдельная точка входа, лежит на /parent/ рядом с CRM
export default defineConfig({
  root: 'parent',
  base: '/parent/',
  publicDir: false,
  build: { outDir: '../dist/parent', emptyOutDir: false },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        id: '/parent/',
        name: 'iSwim для родителей',
        short_name: 'iSwim',
        description: 'Расписание и занятия вашего ребёнка в школе плавания iSwim',
        lang: 'ru',
        start_url: '/parent/',
        scope: '/parent/',
        display: 'standalone',
        background_color: '#eef4f8',
        theme_color: '#0a7cc4',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: { navigateFallback: '/parent/index.html', navigateFallbackAllowlist: [/^\/parent\//] },
    }),
  ],
})
