import { expect, type Page } from '@playwright/test';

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
