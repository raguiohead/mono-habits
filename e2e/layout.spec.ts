import { test, expect } from '@playwright/test';
import { openWithExamples } from './helpers';

// Largura CSS de um celular Android comum
test.use({ viewport: { width: 360, height: 780 } });

test.describe('Layout no celular', () => {
  test('na aba Hábitos, o texto do cartão não é espremido pelos botões', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'Hábitos', exact: true }).last().click();

    const card = page.getByTestId('manage-habit-card').first();
    const cardBox = (await card.boundingBox())!;
    const infoBox = (await card.getByTestId('manage-habit-info').boundingBox())!;
    expect(infoBox.width).toBeGreaterThan(cardBox.width * 0.75);
  });

  test('com a tela rolada, nada aparece por baixo da barra de status', async ({ page }) => {
    // Simula a barra de status transparente do Android 15+
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 40 } });
    await openWithExamples(page);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

    const top = await page.evaluate(() => {
      const el = document.elementFromPoint(window.innerWidth / 2, 20)!;
      return { testId: el.getAttribute('data-testid'), height: el.getBoundingClientRect().height };
    });
    expect(top).toEqual({ testId: 'status-bar-scrim', height: 40 });
  });
});
