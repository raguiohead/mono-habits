import { test, expect } from '@playwright/test';
import { collectConsoleProblems, openWithExamples, progressText } from './helpers';

test.describe('Foco diário', () => {
  test('carrega sem erros de console e mostra o estado vazio', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await page.goto('/');
    await expect(page).toHaveTitle(/MONO \/\/ HABITS/);
    await page.getByText('Aceitar e começar').click();
    await expect(page.getByText('Nenhum hábito cadastrado')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('marca e desmarca um hábito, atualizando o progresso', async ({ page }) => {
    await openWithExamples(page);
    await expect(progressText(page)).toContainText('0 de 4');

    await page.getByRole('button', { name: /^Marcar / }).first().click();
    await expect(progressText(page)).toContainText('1 de 4 hábitos concluídos, 25% do dia');

    await page.getByRole('button', { name: /^Desmarcar / }).first().click();
    await expect(progressText(page)).toContainText('0 de 4 hábitos concluídos, 0% do dia');
  });

  test('cria um hábito pelo modal e ele persiste após recarregar', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Hábito/ }).click();
    await page.locator('#habit-title').fill('Beber água');
    await page.getByRole('button', { name: 'Criar Hábito' }).click();
    await expect(page.getByText('HÁBITOS DO DIA (5)')).toBeVisible();

    await page.reload();
    await expect(page.getByText('HÁBITOS DO DIA (5)')).toBeVisible();
  });

  test('o título do hábito é tratado como texto (sem XSS)', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Hábito/ }).click();
    await page.locator('#habit-title').fill('<img src=x onerror="window.__xss=1">');
    await page.getByRole('button', { name: 'Criar Hábito' }).click();
    await expect(page.getByText('HÁBITOS DO DIA (5)')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  });

  test('cria um hábito de quantidade, incrementa até a meta e desfaz ao reduzir', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Hábito/ }).click();
    await page.locator('#habit-title').fill('Hidratação diária');
    await page.getByRole('radio', { name: 'Quantidade' }).click();
    await page.locator('#habit-amount-target').fill('3');
    await page.locator('#habit-amount-unit').fill('copos');
    await page.getByRole('button', { name: 'Criar Hábito' }).click();

    await expect(page.getByText('HÁBITOS DO DIA (5)')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Editar progresso de Hidratação diária: 0/3 copos' })).toBeVisible();
    await expect(progressText(page)).toContainText('0 de 5 hábitos concluídos, 0% do dia');

    const plusBtn = page.getByRole('button', { name: 'Aumentar Hidratação diária em 1' });
    const minusBtn = page.getByRole('button', { name: 'Diminuir Hidratação diária em 1' });

    await plusBtn.click();
    await expect(page.getByRole('button', { name: 'Editar progresso de Hidratação diária: 1/3 copos' })).toBeVisible();
    await expect(progressText(page)).toContainText('0 de 5 hábitos concluídos, 0% do dia');

    await plusBtn.click();
    await plusBtn.click();
    await expect(page.getByRole('button', { name: 'Editar progresso de Hidratação diária: 3/3 copos' })).toBeVisible();
    await expect(progressText(page)).toContainText('1 de 5 hábitos concluídos, 20% do dia');

    // Voltar abaixo da meta desfaz a conclusão do dia
    await minusBtn.click();
    await expect(page.getByRole('button', { name: 'Editar progresso de Hidratação diária: 2/3 copos' })).toBeVisible();
    await expect(progressText(page)).toContainText('0 de 5 hábitos concluídos, 0% do dia');

    // Tocar no rótulo permite digitar o valor direto
    await page.getByRole('button', { name: 'Editar progresso de Hidratação diária: 2/3 copos' }).click();
    const input = page.getByRole('spinbutton', { name: 'Valor atual de Hidratação diária' });
    await input.fill('3');
    await input.press('Enter');
    await expect(page.getByRole('button', { name: 'Editar progresso de Hidratação diária: 3/3 copos' })).toBeVisible();
    await expect(progressText(page)).toContainText('1 de 5 hábitos concluídos, 20% do dia');

    // Modo Discreto oculta a unidade e mostra só os números
    await page.getByRole('button', { name: 'Ativar modo discreto' }).click();
    await expect(page.getByRole('button', { name: 'Editar progresso de Hábito oculto: 3/3' })).toBeVisible();
  });
});

test.describe('Navegação e preferências', () => {
  test('percorre as abas Grafo, Pomo e Hábitos sem erros', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await openWithExamples(page);
    const nav = (name: string) => page.getByRole('button', { name, exact: true }).last();

    await nav('Grafo').click();
    await nav('Pomo').click();
    await expect(page.getByRole('button', { name: /Iniciar/ })).toBeVisible();
    await nav('Hábitos').click();
    await nav('Foco').click();
    await expect(page.getByText('HÁBITOS DO DIA (4)')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('o Pomo inicia e o cronômetro corre', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'Pomo', exact: true }).last().click();
    await expect(page.getByText('25:00')).toBeVisible();
    await page.getByRole('button', { name: /Iniciar/ }).click();
    await expect(page.getByText(/^24:5\d$/)).toBeVisible({ timeout: 5000 });
  });

  test('o modo discreto oculta os títulos e a alternância rápida vale só até recarregar', async ({ page }) => {
    await openWithExamples(page);
    const before = await page.locator('main, body').first().innerText();

    await page.getByRole('button', { name: 'Ativar modo discreto' }).click();
    await expect(page.getByRole('button', { name: 'Desativar modo discreto' })).toBeVisible();
    const during = await page.locator('main, body').first().innerText();
    expect(during).not.toEqual(before);

    // Alternância rápida (botão de olho): vale até recarregar (SettingsContext)
    await page.reload();
    await expect(page.getByRole('button', { name: 'Ativar modo discreto' })).toBeVisible();
  });
});

test.describe('PWA', () => {
  test('abre offline depois que o service worker é instalado', async ({ page, context }) => {
    await page.goto('/');
    await page.waitForFunction(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active));
    await page.reload(); // passa a ser controlada pelo service worker
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

    await context.setOffline(true);
    await page.reload();
    await expect(page).toHaveTitle(/MONO \/\/ HABITS/);
  });
});

test.describe('Captura rápida de tarefas', () => {
  test('entende data e hora no Pomo, permite desfazer chip e cria com Enter', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'Pomo', exact: true }).last().click();

    const input = page.locator('#pomo-quick-task-input');
    await input.fill('estudar Tera amanhã 19h');
    await expect(page.getByRole('button', { name: /Descartar data reconhecida: Amanhã/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Descartar horário reconhecido: 19:00/ })).toBeVisible();

    await input.press('Enter');
    const row = page.getByTestId('task-row').first();
    await expect(row).toContainText('estudar Tera');
    await expect(row).toContainText('AMANHÃ · 19:00');

    // Descartando um chip antes de criar
    await input.fill('revisar slides amanhã 9h');
    await page.getByRole('button', { name: /Descartar horário reconhecido: 09:00/ }).click();
    await input.press('Enter');
    const secondRow = page.getByTestId('task-row').filter({ hasText: 'revisar slides 9h' });
    await expect(secondRow).toBeVisible();
    await expect(secondRow).toContainText('AMANHÃ');
    await expect(secondRow).not.toContainText('09:00');
  });

  test('atalho /?capture=1 abre direto no campo de captura com foco', async ({ page }) => {
    await openWithExamples(page);
    await page.goto('/?capture=1');

    const modalInput = page.locator('#quick-capture-modal-input');
    await expect(modalInput).toBeVisible();
    await expect(modalInput).toBeFocused();

    await modalInput.fill('comprar café amanhã 2p');
    await modalInput.press('Enter');
    await expect(modalInput).not.toBeVisible();

    await page.getByRole('button', { name: 'Pomo', exact: true }).last().click();
    await expect(page.getByTestId('task-row').first()).toContainText('comprar café');
  });
});
