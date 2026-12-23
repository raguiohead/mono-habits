/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
import fs from 'fs';
import { staticPagesPlugin } from './scripts/staticPagesPlugin';

const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'));

export default defineConfig({
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/rules/**', 'e2e/**', 'mcp/**'],
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    staticPagesPlugin(),
    VitePWA({
      injectRegister: null,
      // SW próprio (src/sw.ts): precisa tratar cliques nas notificações, o que o generateSW não permite
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'icon.svg'],
      manifest: {
        name: 'MONO // HABITS',
        short_name: 'MonoHabits',
        description: 'Rastreador diário de hábitos estritamente monocromático e focado em consistência.',
        lang: 'pt-BR',
        theme_color: '#09090b',
        background_color: '#09090b',
        display: 'standalone',
        orientation: 'portrait-primary',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable'
          }
        ],
        shortcuts: [
          {
            name: 'Nova tarefa',
            short_name: 'Nova tarefa',
            description: 'Captura rápida de tarefa com data e hora',
            url: '/?capture=1',
            icons: [
              {
                src: '/icon-192.png',
                sizes: '192x192',
                type: 'image/png'
              }
            ]
          }
        ]
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest,woff,woff2}'],
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2', 'sobre.html', 'privacidade.html', 'google*.html']
      }
    })
  ],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true
  },
  build: {
    rollupOptions: {
      output: {
        // Firebase é a maior dependência: em um chunk próprio, cacheado entre deploys do app
        manualChunks(id) {
          // Analytics e Cloud Messaging são opcionais e carregados sob demanda: ficam fora do chunk principal
          if (/node_modules\/(@firebase\/(analytics|messaging|installations)|firebase\/(analytics|messaging))/.test(id)) return;
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) return 'firebase';
        }
      }
    }
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  }
});
