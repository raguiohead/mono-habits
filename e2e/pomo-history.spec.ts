import { test, expect, collectConsoleProblems, E2E_CLOCK_START } from './helpers';

const POMO_SESSIONS_KEY = 'mono_habits_pomo_sessions_v1';

const baseTime = new Date(E2E_CLOCK_START).getTime();

const seededSessions = [
  {
    id: 'pomo-today-1',
    kind: 'focus',
    startedAt: baseTime - 30 * 60 * 1000,
    endedAt: baseTime - 5 * 60 * 1000,
    plannedSeconds: 1500,
    actualSeconds: 1500,
    completed: true
  },
  {
    id: 'pomo-today-2',
    kind: 'focus',
    startedAt: baseTime - 60 * 60 * 1000,
    endedAt: baseTime - 50 * 60 * 1000,
    plannedSeconds: 1500,
    actualSeconds: 600,
    completed: false
  },
  {
    id: 'pomo-yesterday',
    kind: 'short',
    startedAt: baseTime - 24 * 60 * 60 * 1000,
    endedAt: baseTime - 24 * 60 * 60 * 1000 + 300 * 1000,
    plannedSeconds: 300,
    actualSeconds: 300,
    completed: true
  }
];

async function openPomoWithSessions(page: import('@playwright/test').Page, sessions = seededSessions) {
  await page.addInitScript(
    ([key, value]) => {
      if (!sessionStorage.getItem('e2e_pomo_seeded')) {
        localStorage.setItem(key, value);
        sessionStorage.setItem('e2e_pomo_seeded', '1');
      }
    },
    [POMO_SESSIONS_KEY, JSON.stringify(sessions)]
  );
  await page.goto('/');
  await page.getByText('Aceitar e começar').click();
  await page.getByRole('button', { name: 'Pomo' }).first().click();
  await expect(page.getByRole('heading', { name: 'Histórico' })).toBeVisible();
}

test('limpa o histórico após confirmação, zera o resumo e não volta após recarregar', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await openPomoWithSessions(page);

  await expect(page.getByRole('button', { name: 'Limpar histórico' })).toBeVisible();
  await expect(page.getByText('35min')).toBeVisible();

  // Abre modal e cancela — nada é apagado
  await page.getByRole('button', { name: 'Limpar histórico' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Limpar histórico do Pomo' })).toBeVisible();
  await expect(dialog.getByText(/Todas as 3 sessões do Pomo serão removidas/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByText('35min')).toBeVisible();

  // Confirma limpeza
  await page.getByRole('button', { name: 'Limpar histórico' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Limpar histórico' }).click();

  await expect(page.getByText('Histórico limpo.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Desfazer' })).toBeVisible();
  await expect(page.getByText(/Nenhuma sessão registrada ainda/)).toBeVisible();
  await expect(page.getByText('0s')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Limpar histórico' })).toBeHidden();

  // Recarrega a página para provar que as sessões não voltam
  await page.reload();
  await page.getByRole('button', { name: 'Pomo' }).first().click();
  await expect(page.getByText(/Nenhuma sessão registrada ainda/)).toBeVisible();
  await expect(page.getByText('0s')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Limpar histórico' })).toBeHidden();

  expect(problems).toEqual([]);
});

test('desfaz a limpeza pelo toast e não afeta um Pomo em andamento', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await openPomoWithSessions(page, [seededSessions[0]]);

  // Inicia um Pomo antes de limpar
  await page.getByRole('button', { name: 'Iniciar' }).click();
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();

  // Limpa o histórico com o timer rodando
  await page.getByRole('button', { name: 'Limpar histórico' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/1 sessão do Pomo será removida/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Limpar histórico' }).click();

  await expect(page.getByText(/Nenhuma sessão registrada ainda/)).toBeVisible();
  // Timer continua rodando
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();

  // Desfaz pelo toast
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.getByText('Histórico restaurado.')).toBeVisible();
  await expect(page.getByText('25min')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Limpar histórico' })).toBeVisible();

  expect(problems).toEqual([]);
});
