import { test as base, expect, type Page } from '@playwright/test';

/**
 * Data/hora determinística usada como ponto de partida do relógio do navegador na suíte e2e:
 * quarta-feira, 10/06/2026 às 10:00 (horário local).
 * - Dia útil: todos os 4 hábitos de exemplo ficam programados (sáb/dom só têm 2).
 * - 10:00: período da manhã, longe da virada do dia, fora da janela do lembrete das 09:00
 *   (timeline), antes das 20:00 (janela noturna do Replanejar) e dentro da grade da visão Dia.
 */
export const E2E_CLOCK_START = '2026-06-10T10:00:00';

/**
 * Fixture compartilhado que instala o relógio do Playwright em `clockStart` antes de cada teste.
 * Usa `page.clock.install({ time })` sem pausar, deixando `Date.now()` e os timers (`setTimeout`,
 * `setInterval`, etc.) avançarem em tempo real — mantendo funcionais o cronômetro do Pomo,
 * toasts com temporizador, animações e o service worker offline.
 */
export const test = base.extend<{ clockStart: string }>({
  clockStart: [E2E_CLOCK_START, { option: true }],
  page: async ({ page, clockStart }, use) => {
    await page.clock.install({ time: new Date(clockStart) });
    await use(page);
  }
});

export { expect };

/** Coleta erros e avisos de console e exceções da página, para o teste falhar se houver algum. */
export function collectConsoleProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

/** Abre o app, aceita os termos e carrega os 4 hábitos de exemplo. */
export async function openWithExamples(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByText('Aceitar e começar').click();
  await page.getByText('Carregar 4 Hábitos Exemplo').click();
  await expect(page.getByText('HÁBITOS DO DIA (4)')).toBeVisible();
}

export const progressText = (page: Page) => page.getByText(/\d+ de \d+ hábitos concluídos, \d+% do dia/);
