import { test, expect, openWithExamples } from './helpers';

test.describe('Melhorias de UX 2.0', () => {
  test('item 1: atalho N abre captura rápida no desktop e ignora foco em input', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openWithExamples(page);

    await page.keyboard.press('n');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Criar' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Tarefa/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();

    // Foco em input deve ignorar N
    const quickInput = page.locator('#focus-quick-task-input');
    await quickInput.focus();
    await page.keyboard.type('n');
    await expect(quickInput).toHaveValue('n');
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('item 2: tarefas de hoje aparecem no Foco > Lista no celular e não entram no progresso dos hábitos', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWithExamples(page);

    await page.evaluate(() => {
      const now = new Date();
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const todayKey = fmt(now);
      const t = now.getTime();
      localStorage.setItem(
        'mono_habits_tasks_v1',
        JSON.stringify([
          {
            id: 'task-today-1',
            title: 'Enviar relatório',
            estimatedPomos: 1,
            done: false,
            dueDate: todayKey,
            createdAt: t,
            updatedAt: t,
            order: 0
          }
        ])
      );
    });
    await page.reload();

    const sectionToggle = page.getByRole('button', { name: /TAREFAS DE HOJE \(1\)/i });
    await expect(sectionToggle).toBeVisible();
    await expect(page.getByText('0/4')).toBeVisible();

    // Abrir edição da tarefa
    await page.getByRole('button', { name: 'Editar "Enviar relatório"' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Editar Tarefa' });
    await expect(editDialog).toBeVisible();
    await editDialog.getByRole('button', { name: 'Fechar' }).click();

    // Concluir a tarefa ali mesmo
    await page.getByRole('checkbox', { name: /Marcar "Enviar relatório"/i }).click();
    await expect(page.getByRole('button', { name: /TAREFAS DE HOJE/i })).not.toBeVisible();
    await expect(page.getByText('0/4')).toBeVisible();
  });

  test('item 5: formulário de hábito tem Mais opções recolhido por padrão e aberto quando há descrição', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWithExamples(page);

    await page.getByRole('button', { name: 'Novo Hábito' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo Hábito' });
    await expect(dialog).toBeVisible();

    const moreBtn = dialog.getByRole('button', { name: 'Mais opções' });
    await expect(moreBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(dialog.getByRole('button', { name: 'Criar Hábito' })).toBeVisible();

    await moreBtn.click();
    await expect(moreBtn).toHaveAttribute('aria-expanded', 'true');
    await dialog.getByLabel('Descrição (opcional)').fill('10 páginas antes de dormir');
    await dialog.getByLabel('Nome do Hábito *').fill('Ler à noite');
    await dialog.getByRole('button', { name: 'Criar Hábito' }).click();
    await expect(dialog).not.toBeVisible();

    // Editar hábito com descrição abre Mais opções automaticamente
    await page.getByRole('button', { name: 'Ver detalhes de Ler à noite' }).first().click();
    const detail = page.getByRole('dialog');
    await detail.getByRole('button', { name: 'Editar' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Editar Hábito' });
    await expect(editDialog.getByRole('button', { name: 'Mais opções' })).toHaveAttribute('aria-expanded', 'true');
  });

  test('item 6: replanejar pré-seleciona Hoje para tarefa de ontem e Amanhã para tarefa de hoje à noite', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-06-10T21:00:00') });
    await openWithExamples(page);

    await page.evaluate(() => {
      const t = Date.now();
      localStorage.setItem(
        'mono_habits_tasks_v1',
        JSON.stringify([
          {
            id: 't-old',
            title: 'Tarefa atrasada',
            estimatedPomos: 1,
            done: false,
            dueDate: '2026-06-09',
            createdAt: t,
            updatedAt: t,
            order: 0
          },
          {
            id: 't-evening',
            title: 'Tarefa da noite',
            estimatedPomos: 1,
            done: false,
            dueDate: '2026-06-10',
            createdAt: t,
            updatedAt: t,
            order: 1
          }
        ])
      );
      localStorage.removeItem('mono_habits_replan_dismissed_v1');
    });
    await page.reload();

    await page.getByRole('button', { name: 'Replanejar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Replanejar' });
    await expect(dialog.getByRole('radiogroup', { name: 'Destino de Tarefa atrasada' }).getByRole('radio', { name: 'Hoje' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByRole('radiogroup', { name: 'Destino de Tarefa da noite' }).getByRole('radio', { name: 'Amanhã' })).toHaveAttribute('aria-checked', 'true');
  });

  test('item 7: arquivar hábito exibe aviso com Desfazer dentro do modal sem cobrir Excluir e restaura ao clicar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWithExamples(page);

    await page.getByRole('button', { name: 'Ver detalhes de Ler 20 páginas de um livro' }).first().click();
    const detail = page.getByRole('dialog');
    await detail.getByRole('button', { name: 'Arquivar' }).click();

    const toast = detail.getByRole('status', { name: 'Notificações' });
    await expect(toast).toBeVisible();
    await expect(toast).toContainText('Hábito arquivado.');
    const undoBtn = detail.getByRole('button', { name: 'Desfazer' });
    await expect(undoBtn).toBeVisible();

    const toastBox = await toast.boundingBox();
    const deleteBox = await detail.getByRole('button', { name: 'Excluir', exact: true }).boundingBox();
    expect(toastBox).toBeTruthy();
    expect(deleteBox).toBeTruthy();
    expect(toastBox!.y + toastBox!.height).toBeLessThan(deleteBox!.y);

    await undoBtn.click();
    await expect(detail.getByText('Hábito restaurado.')).toBeVisible();
    await expect(page.getByText('HÁBITOS DO DIA (4)')).toBeVisible();
  });

  test('item 8: visão Dia mostra progresso de quantidade e controles -/+', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByText('Aceitar e começar').click();

    await page.evaluate(() => {
      const createdAt = Date.now() - 86400000 * 3;
      const now = new Date();
      const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      localStorage.setItem(
        'mono_habits_data_v1',
        JSON.stringify([
          {
            id: 'habit-water',
            title: 'Beber água',
            category: 'Saúde',
            icon: 'droplets',
            hideTitle: false,
            frequency: [0, 1, 2, 3, 4, 5, 6],
            archived: false,
            createdAt,
            amountGoal: { type: 'count', target: 4, unit: 'copos' }
          }
        ])
      );
      localStorage.setItem(
        'mono_habits_progress_v1',
        JSON.stringify({ [todayKey]: { 'habit-water': 2 } })
      );
    });
    await page.reload();

    await page.getByRole('tab', { name: 'Dia' }).click();
    await expect(page.getByText('2/4 copos')).toBeVisible();
    await page.getByRole('button', { name: /Aumentar Beber água/i }).click();
    await expect(page.getByText('3/4 copos')).toBeVisible();
    await page.getByRole('button', { name: /Diminuir Beber água/i }).click();
    await expect(page.getByText('2/4 copos')).toBeVisible();
  });

  test('item 10: Configurações resume integrações e permite escolher Tema Claro/Escuro/Sistema', async ({ page }) => {
    await openWithExamples(page);

    await page.evaluate(() => {
      localStorage.setItem(
        'mono_habits_settings_v1',
        JSON.stringify({
          googleTasks: { listId: 'list-1', listTitle: 'tasks' }
        })
      );
    });
    await page.reload();

    await page.getByRole('button', { name: 'Configurações' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Configurações' });
    await expect(dialog.getByText('Google Tasks conectado · Agenda desligada')).toBeVisible();

    await dialog.getByRole('button', { name: /Aparência e acessibilidade/i }).click();
    const themeGroup = page.getByRole('radiogroup', { name: 'Tema' });
    await expect(themeGroup).toBeVisible();
    await themeGroup.getByRole('radio', { name: 'Claro' }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(false);
    await themeGroup.getByRole('radio', { name: 'Escuro' }).click();
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);

    // Escape volta da seção para o menu principal preservando o foco; segundo Escape fecha Configurações
    await page.keyboard.press('Escape');
    const settingsDialog = page.getByRole('dialog', { name: 'Configurações' });
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog.getByRole('button', { name: /Aparência e acessibilidade/i })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
