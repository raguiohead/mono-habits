import { test, expect, collectConsoleProblems, openWithExamples, progressText } from './helpers';

test.describe('Linha do tempo do dia (visão Dia)', () => {
  test('alterna Lista | Dia, persiste escolha e conclui hábito na linha do tempo', async ({ page }) => {
    await page.context().grantPermissions(['notifications']);
    const problems = collectConsoleProblems(page);
    await openWithExamples(page);

    // Cria um hábito com horário de lembrete para aparecer na grade horária
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Hábito/ }).click();
    await page.locator('#habit-title').fill('Meditar com horário');
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.getByRole('switch', { name: /Lembrar neste horário/ }).click();
    await page.locator('#habit-reminder-time').fill('09:00');
    await page.getByRole('button', { name: 'Criar Hábito' }).click();
    await expect(page.getByText('HÁBITOS DO DIA (5)')).toBeVisible();

    // Alterna para visão Dia
    await page.getByRole('tab', { name: 'Dia', exact: true }).click();
    await expect(page.getByTestId('day-timeline')).toBeVisible();
    await expect(page.getByTestId('timeline-block-habit')).toContainText('Meditar com horário');
    await expect(page.getByTestId('timeline-untimed')).toBeVisible();

    // Escolha persiste após recarregar
    await page.reload();
    await expect(page.getByTestId('day-timeline')).toBeVisible();

    // Marca o hábito direto na linha do tempo
    const habitCheckbox = page
      .getByTestId('timeline-block-habit')
      .getByRole('checkbox', { name: /Meditar com horário/ });
    await habitCheckbox.click();
    await expect(habitCheckbox).toHaveAttribute('aria-checked', 'true');

    // Ao voltar para Lista, a conclusão reflete no progresso diário
    await page.getByRole('tab', { name: 'Lista', exact: true }).click();
    await expect(progressText(page)).toContainText('1 de 5 hábitos concluídos, 20% do dia');
    expect(problems).toEqual([]);
  });

  test('Modo Discreto oculta títulos de eventos e hábitos na visão Dia e seção Google Agenda existe nas Configurações', async ({
    page
  }) => {
    await openWithExamples(page);

    // Simula cache local de hoje com um evento sensível do Google Agenda
    await page.evaluate(() => {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      const todayKey = `${y}-${m}-${d}`;
      const start = new Date(y, now.getMonth(), now.getDate(), 10, 0, 0, 0).toISOString();
      const end = new Date(y, now.getMonth(), now.getDate(), 11, 0, 0, 0).toISOString();

      localStorage.setItem(
        'mono_habits_calendar_v1',
        JSON.stringify({
          enabled: true,
          calendarIds: ['primary'],
          calendars: [{ id: 'primary', summary: 'Pessoal', primary: true, selected: true }],
          updatedAt: Date.now(),
          lastSyncAt: Date.now(),
          todayCache: {
            dateKey: todayKey,
            fetchedAt: Date.now(),
            events: [
              {
                id: 'ev-secret',
                summary: 'Consulta confidencial',
                start,
                end,
                allDay: false,
                calendarId: 'primary'
              }
            ]
          }
        })
      );
    });

    await page.reload();
    await page.getByRole('tab', { name: 'Dia', exact: true }).click();
    await expect(page.getByTestId('timeline-block-event')).toContainText('Consulta confidencial');

    // Liga Modo Discreto: evento vira "Evento" e não vaza o título original
    await page.getByRole('button', { name: 'Ativar modo discreto' }).click();
    await expect(page.getByTestId('timeline-block-event')).toContainText('Evento');
    await expect(page.getByTestId('timeline-block-event')).not.toContainText('Consulta confidencial');
    await expect(page.getByTestId('timeline-untimed')).not.toContainText('Ler 20 páginas');

    // Abre Configurações e verifica a seção Google Agenda + desconectar limpa cache
    await page.getByRole('button', { name: /Configurações/ }).click();
    await page.getByRole('button', { name: /Integrações/ }).click();
    await expect(page.getByRole('heading', { name: /Google Agenda/ })).toBeVisible();
    await page.getByRole('button', { name: 'Desconectar Google Agenda' }).click();

    const storedAfterDisconnect = await page.evaluate(() =>
      localStorage.getItem('mono_habits_calendar_v1')
    );
    expect(storedAfterDisconnect).toBeNull();
  });
});
