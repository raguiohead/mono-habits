import { test, expect, openWithExamples } from './helpers';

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

  test('no Grafo (30d), nenhum rótulo do gráfico Evolução é cortado', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'Grafo', exact: true }).last().click();
    await page.getByRole('tab', { name: '30d', exact: true }).click();

    const chart = page.getByRole('img', { name: 'Gráfico de Últimos 30 dias' });
    await expect(chart).toBeVisible();

    const metrics = await chart.evaluate((el) => {
      const row = el.nextElementSibling!;
      const cardRect = el.closest('.rounded-2xl')!.getBoundingClientRect();
      const spans = [...row.querySelectorAll('span')].filter((s) => s.textContent?.trim());
      const rects = spans.map((s) => {
        const r = s.getBoundingClientRect();
        return {
          text: s.textContent!.trim(),
          clipped: s.scrollWidth > s.clientWidth,
          left: r.left,
          right: r.right,
          outsideCard: r.left < cardRect.left || r.right > cardRect.right
        };
      });
      const overlaps = rects.slice(1).filter((r, i) => r.left < rects[i].right).length;
      return {
        count: rects.length,
        clipped: rects.filter((r) => r.clipped).map((r) => r.text),
        outsideCard: rects.filter((r) => r.outsideCard).map((r) => r.text),
        overlaps,
        hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth
      };
    });

    expect(metrics).toEqual({
      count: 6,
      clipped: [],
      outsideCard: [],
      overlaps: 0,
      hScroll: false
    });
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
