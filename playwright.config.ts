import { defineConfig } from '@playwright/test';

/**
 * Testes de ponta a ponta (e2e) do app web, contra o build de produção servido por `vite preview`
 * (assim o service worker e o PWA são testados como o usuário os recebe).
 *
 * PW_CHROMIUM_PATH: caminho de um Chromium já instalado (ambientes sem `playwright install`).
 */
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 390, height: 844 },
    trace: 'off',
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}
  },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000
  }
});
