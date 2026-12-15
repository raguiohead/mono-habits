import { test, expect } from '@playwright/test';
import { collectConsoleProblems, openWithExamples } from './helpers';

test.describe('Monólito (recompensa visual)', () => {
  test('exibe no Foco, atualiza a contagem e abre o cartão completo no Grafo', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await openWithExamples(page);

    // Os hábitos de exemplo vêm com 15 check-ins (5 dias × 3) → nível 2, faltam 15 para o nível 3
    const monolithBtn = page.getByRole('button', { name: /Monólito nível 2, próxima camada em 15 check-ins/ });
    await expect(monolithBtn).toBeVisible();

    await page.getByRole('button', { name: /^Marcar / }).first().click();
    await expect(
      page.getByRole('button', { name: /Monólito nível 2, próxima camada em 14 check-ins/ })
    ).toBeVisible();

    // Tocar no Monólito no Foco navega para o Grafo
    await page.getByRole('button', { name: /Monólito nível 2/ }).click();
    const card = page.getByRole('region', { name: 'Monólito' });
    await expect(card).toBeVisible();
    await expect(card.getByText('Próxima camada')).toBeVisible();
    await expect(card.getByText(/de 7 dias na última semana/)).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('ao subir de nível mostra o efeito e o toast, e nunca perde camadas', async ({ page }) => {
    await openWithExamples(page);

    // Semeia 4 check-ins em dias anteriores (nível 0, falta 1 check-in para o nível 1)
    await page.evaluate(() => {
      const logs: Record<string, string[]> = {};
      for (let i = 1; i <= 4; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        logs[key] = ['habit-1'];
      }
      localStorage.setItem('mono_habits_logs_v1', JSON.stringify(logs));
      localStorage.setItem('mono_habits_monolith_seen_v1', '0');
    });
    await page.reload();

    await expect(
      page.getByRole('button', { name: /Monólito nível 0, próxima camada em 1 check-in$/ })
    ).toBeVisible();

    // 5º check-in: sobe para nível 1
    await page.getByRole('button', { name: /^Marcar / }).first().click();
    await expect(page.getByTestId('monolith-levelup-fx')).toBeAttached();
    await expect(page.getByText('Nova camada no seu Monólito.')).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Monólito nível 1, próxima camada em 10 check-ins/ })
    ).toBeVisible();

    // Desmarcar não reduz o nível já alcançado
    await page.getByRole('button', { name: /^Desmarcar / }).first().click();
    await expect(page.getByRole('button', { name: /Monólito nível 1,/ })).toBeVisible();
  });

  test('com reduzir movimento exibe só o toast ao subir de nível', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openWithExamples(page);

    await page.evaluate(() => {
      const logs: Record<string, string[]> = {};
      for (let i = 1; i <= 4; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        logs[key] = ['habit-1'];
      }
      localStorage.setItem('mono_habits_logs_v1', JSON.stringify(logs));
      localStorage.setItem('mono_habits_monolith_seen_v1', '0');
    });
    await page.reload();

    await page.getByRole('button', { name: /^Marcar / }).first().click();
    await expect(page.getByText('Nova camada no seu Monólito.')).toBeVisible();
    await expect(page.getByTestId('monolith-levelup-fx')).toHaveCount(0);
  });
});
