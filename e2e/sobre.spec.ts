import { test, expect } from '@playwright/test';

test.describe('Páginas públicas estáticas (/sobre e /privacidade)', () => {
  test('/sobre carrega sem JavaScript, sem login e sem modal por cima', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();

    const response = await page.goto('/sobre');
    expect(response?.status()).toBe(200);

    await expect(page.getByRole('heading', { level: 1, name: 'MONO // HABITS' })).toBeVisible();
    await expect(page.getByText('Google Tarefas')).toBeVisible();
    await expect(page.getByText('Google Agenda')).toBeVisible();
    await expect(page.getByText('English Summary')).toBeVisible();
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);

    const privacyLink = page.getByRole('link', { name: 'Privacidade' }).first();
    await expect(privacyLink).toHaveAttribute('href', '/privacidade');
    await expect(page.getByRole('link', { name: 'Abrir o app' })).toHaveAttribute('href', '/');

    await privacyLink.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Política de Privacidade' })).toBeVisible();
    await expect(page.getByText('Google API Services User Data Policy').first()).toBeVisible();
    await expect(page.locator('a[href="https://myaccount.google.com/permissions"]')).toBeVisible();

    await context.close();
  });

  test('/sobre não é interceptado pelo Service Worker do PWA', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    // Dá tempo para o SW registrar (se suportado no navegador)
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready.catch(() => undefined);
      }
    });

    await page.goto('/sobre');
    await expect(page.getByRole('heading', { level: 1, name: 'MONO // HABITS' })).toBeVisible();
    await expect(page.getByText('English Summary')).toBeVisible();
    await expect(page.locator('#root')).toHaveCount(0);
  });
});
