import { test, expect } from '@playwright/test';
import { collectConsoleProblems } from './helpers';

async function seedReplanScenario(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByText('Aceitar e começar').click();

  const keys = await page.evaluate(() => {
    const now = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const createdAt = now.getTime() - 86400000 * 7;

    const yesterdayKey = fmt(yesterday);
    const todayKey = fmt(now);
    const tomorrowKey = fmt(tomorrow);

    localStorage.setItem(
      'mono_habits_data_v1',
      JSON.stringify([
        {
          id: 'habit-replan-1',
          title: 'Treino de força',
          category: 'Saúde',
          icon: 'dumbbell',
          hideTitle: false,
          frequency: [0, 1, 2, 3, 4, 5, 6],
          archived: false,
          createdAt
        }
      ])
    );
    localStorage.setItem('mono_habits_logs_v1', JSON.stringify({}));
    localStorage.setItem('mono_habits_graces_v1', JSON.stringify({}));
    localStorage.setItem(
      'mono_habits_tasks_v1',
      JSON.stringify([
        {
          id: 'task-overdue-1',
          title: 'Revisar contrato do cliente',
          estimatedPomos: 2,
          done: false,
          dueDate: yesterdayKey,
          dueTime: '18:00',
          createdAt,
          updatedAt: createdAt,
          order: 0
        }
      ])
    );
    localStorage.removeItem('mono_habits_replan_dismissed_v1');

    return { yesterdayKey, todayKey, tomorrowKey };
  });

  await page.reload();
  return keys;
}

test.describe('Replanejar o dia', () => {
  test('move tarefas atrasadas para amanhã por padrão sem gastar graça, e permite desfazer', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    const { yesterdayKey, tomorrowKey } = await seedReplanScenario(page);

    const notice = page.getByRole('region', { name: 'Replanejar o dia' });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('1 tarefa e 1 hábito ficaram de ontem');

    await notice.getByRole('button', { name: 'Replanejar' }).click();

    const dialog = page.getByRole('dialog', { name: 'Replanejar' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('radio', { name: 'Amanhã' })).toHaveAttribute('aria-checked', 'true');
    const graceSwitch = dialog.getByRole('switch', { name: /Treino de força/ });
    await expect(graceSwitch).toHaveAttribute('aria-checked', 'false');

    await dialog.getByRole('button', { name: 'Aplicar' }).click();

    await expect(dialog).not.toBeVisible();
    await expect(notice).not.toBeVisible();
    await expect(page.getByText('Dia replanejado.')).toBeVisible();

    const afterApply = await page.evaluate(() => ({
      tasks: JSON.parse(localStorage.getItem('mono_habits_tasks_v1') || '[]'),
      graces: JSON.parse(localStorage.getItem('mono_habits_graces_v1') || '{}')
    }));
    expect(afterApply.tasks[0].dueDate).toBe(tomorrowKey);
    expect(afterApply.tasks[0].dueTime).toBeUndefined();
    expect(afterApply.graces).toEqual({});

    // Desfazer restaura a tarefa (incluindo horário) e reexibe o aviso
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(page.getByText('Replanejamento desfeito.')).toBeVisible();
    await expect(notice).toBeVisible();

    const afterUndo = await page.evaluate(() => ({
      tasks: JSON.parse(localStorage.getItem('mono_habits_tasks_v1') || '[]'),
      graces: JSON.parse(localStorage.getItem('mono_habits_graces_v1') || '{}')
    }));
    expect(afterUndo.tasks[0].dueDate).toBe(yesterdayKey);
    expect(afterUndo.tasks[0].dueTime).toBe('18:00');
    expect(afterUndo.graces).toEqual({});
    expect(problems).toEqual([]);
  });

  test('aplica dia de graça apenas quando o switch é ligado e restaura ambos ao desfazer', async ({ page }) => {
    const { yesterdayKey, tomorrowKey } = await seedReplanScenario(page);

    const notice = page.getByRole('region', { name: 'Replanejar o dia' });
    await notice.getByRole('button', { name: 'Replanejar' }).click();

    const dialog = page.getByRole('dialog', { name: 'Replanejar' });
    const graceSwitch = dialog.getByRole('switch', { name: /Treino de força/ });
    await graceSwitch.click();
    await expect(graceSwitch).toHaveAttribute('aria-checked', 'true');

    await dialog.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByText('Dia replanejado.')).toBeVisible();

    const afterApply = await page.evaluate(() => ({
      tasks: JSON.parse(localStorage.getItem('mono_habits_tasks_v1') || '[]'),
      graces: JSON.parse(localStorage.getItem('mono_habits_graces_v1') || '{}')
    }));
    expect(afterApply.tasks[0].dueDate).toBe(tomorrowKey);
    expect(afterApply.graces[yesterdayKey]).toEqual(['habit-replan-1']);

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(page.getByText('Replanejamento desfeito.')).toBeVisible();

    const afterUndo = await page.evaluate(() => ({
      tasks: JSON.parse(localStorage.getItem('mono_habits_tasks_v1') || '[]'),
      graces: JSON.parse(localStorage.getItem('mono_habits_graces_v1') || '{}')
    }));
    expect(afterUndo.tasks[0].dueDate).toBe(yesterdayKey);
    expect(afterUndo.graces).toEqual({});
  });

  test('dispensar o aviso esconde durante o dia atual e oculta títulos no Modo Discreto', async ({ page }) => {
    const { todayKey } = await seedReplanScenario(page);

    // Modo Discreto oculta o título do hábito dentro do modal
    await page.getByRole('button', { name: 'Ativar modo discreto' }).click();
    const notice = page.getByRole('region', { name: 'Replanejar o dia' });
    await notice.getByRole('button', { name: 'Replanejar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Replanejar' });
    await expect(dialog).not.toContainText('Treino de força');
    await expect(dialog).toContainText('•••••••••••');
    await dialog.getByRole('button', { name: 'Fechar' }).click();

    // Dispensar o aviso persiste para a data atual
    await notice.getByRole('button', { name: 'Dispensar aviso de replanejamento' }).click();
    await expect(notice).not.toBeVisible();

    const dismissed = await page.evaluate(() => localStorage.getItem('mono_habits_replan_dismissed_v1'));
    expect(dismissed).toBe(todayKey);

    await page.reload();
    await expect(page.getByRole('region', { name: 'Replanejar o dia' })).not.toBeVisible();
  });
});
