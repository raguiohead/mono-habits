import { test, expect, openWithExamples, progressText } from './helpers';

test.describe('Modal central de detalhes do hábito', () => {
  test('clicar no card abre o modal sem alterar o progresso; checkbox marca sem abrir o modal', async ({ page }) => {
    await openWithExamples(page);
    await expect(progressText(page)).toContainText('0 de 4');

    // Clicar no título (card) abre detalhes e NÃO marca o hábito
    const firstTrigger = page.getByRole('button', { name: /^Ver detalhes de / }).first();
    const habitTitle = (await firstTrigger.innerText()).trim();
    await firstTrigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: habitTitle })).toBeVisible();
    await expect(progressText(page)).toContainText('0 de 4');

    // Fechar pelo botão X
    await dialog.getByRole('button', { name: 'Fechar detalhes' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(progressText(page)).toContainText('0 de 4');

    // Checkbox do card marca direto sem abrir modal
    await page.getByRole('button', { name: `Marcar ${habitTitle}` }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(progressText(page)).toContainText('1 de 4 hábitos concluídos, 25% do dia');
  });

  test('marcar e desmarcar pelo modal atualiza o progresso e mantém o modal aberto', async ({ page }) => {
    await openWithExamples(page);
    const firstTrigger = page.getByRole('button', { name: /^Ver detalhes de / }).first();
    const habitTitle = (await firstTrigger.innerText()).trim();
    await firstTrigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: `Marcar ${habitTitle} como feito` }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: `Desmarcar ${habitTitle}` })).toBeVisible();
    await expect(progressText(page)).toContainText('1 de 4 hábitos concluídos, 25% do dia');

    await dialog.getByRole('button', { name: `Desmarcar ${habitTitle}` }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: `Marcar ${habitTitle} como feito` })).toBeVisible();
    await expect(progressText(page)).toContainText('0 de 4 hábitos concluídos, 0% do dia');
  });

  test('editar fecha o modal de detalhes antes de abrir a edição (sem empilhar)', async ({ page }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: /^Ver detalhes de / }).first().click();

    const detailDialog = page.getByRole('dialog');
    await detailDialog.getByRole('button', { name: 'Editar' }).click();

    // Apenas um dialog visível (HabitModal)
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.locator('#habit-title')).toBeVisible();

    await page.locator('#habit-title').fill('Hábito editado via detalhes');
    await page.getByRole('button', { name: 'Salvar Alterações' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ver detalhes de Hábito editado via detalhes' })).toBeVisible();
  });

  test('excluir exige confirmação: cancelar mantém e confirmar remove o hábito', async ({ page }) => {
    await openWithExamples(page);
    const firstTrigger = page.getByRole('button', { name: /^Ver detalhes de / }).first();
    const habitTitle = (await firstTrigger.innerText()).trim();
    await firstTrigger.click();

    // Clicar em Excluir fecha detalhes e abre DeleteConfirmModal (sem empilhar)
    await page.getByRole('dialog').getByRole('button', { name: 'Excluir', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Excluir Hábito' })).toBeVisible();

    // Cancelar mantém o hábito
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('HÁBITOS DO DIA (4)')).toBeVisible();

    // Confirmar remove o hábito
    await page.getByRole('button', { name: `Ver detalhes de ${habitTitle}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Excluir', exact: true }).click();
    await page.getByRole('button', { name: 'Excluir Definitivamente' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('HÁBITOS DO DIA (3)')).toBeVisible();
  });

  test('arquivar pelo modal marca como arquivado e remove a ação do dia', async ({ page }) => {
    await openWithExamples(page);
    const firstTrigger = page.getByRole('button', { name: /^Ver detalhes de / }).first();
    const habitTitle = (await firstTrigger.innerText()).trim();
    await firstTrigger.click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Arquivar' }).click();

    await expect(dialog.getByText('Arquivado', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: `Marcar ${habitTitle} como feito` })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Restaurar' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByText('HÁBITOS DO DIA (3)')).toBeVisible();

    // Na aba Hábitos > Arquivados, clicar no card também abre os detalhes
    await page.getByRole('button', { name: 'Hábitos', exact: true }).last().click();
    await page.getByRole('button', { name: /Arquivados \(1\)/ }).click();
    await page.getByTestId('manage-habit-card').first().click();
    await expect(page.getByRole('dialog').getByText('Arquivado', { exact: true })).toBeVisible();
  });

  test('abertura por teclado e Esc fecha devolvendo o foco ao gatilho', async ({ page }) => {
    await openWithExamples(page);
    const firstTrigger = page.getByRole('button', { name: /^Ver detalhes de / }).first();
    await firstTrigger.focus();
    await expect(firstTrigger).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(firstTrigger).toBeFocused();
  });

  test('título oculto não vaza nome, descrição nem unidade no modal', async ({ page }) => {
    await openWithExamples(page);
    // Cria um hábito com título, descrição e meta de quantidade
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Hábito/ }).click();
    await page.locator('#habit-title').fill('Segredo pessoal');
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.locator('#habit-description').fill('Descrição confidencial do hábito');
    await page.getByRole('radio', { name: 'Quantidade' }).click();
    await page.locator('#habit-amount-target').fill('5');
    await page.locator('#habit-amount-unit').fill('pílulas');
    await page.getByRole('button', { name: 'Criar Hábito' }).click();

    // Ativa modo discreto global
    await page.getByRole('button', { name: 'Ativar modo discreto' }).click();
    await page.getByRole('button', { name: 'Ver detalhes de hábito oculto' }).last().click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const dialogText = await dialog.innerText();
    expect(dialogText).not.toContain('Segredo pessoal');
    expect(dialogText).not.toContain('Descrição confidencial do hábito');
    expect(dialogText).not.toContain('pílulas');
    expect(dialogText).toContain('0/5');
  });

  test('visão Dia (com e sem horário) e aba Hábitos abrem os detalhes', async ({ page }) => {
    await openWithExamples(page);
    // Cria um hábito com lembrete para aparecer com horário na visão Dia
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Hábito/ }).click();
    await page.locator('#habit-title').fill('Alongar manhã');
    await page.getByRole('button', { name: 'Mais opções' }).click();
    await page.getByRole('switch', { name: /Lembrar neste horário/ }).click();
    await page.locator('#habit-reminder-time').fill('09:00');
    await page.getByRole('button', { name: 'Criar Hábito' }).click();

    // Vai para visão Dia (mobile/tablet) ou Agenda do Dia (desktop)
    const diaTab = page.getByRole('tab', { name: 'Dia', exact: true });
    if (await diaTab.isVisible()) {
      await diaTab.click();
    }

    // Bloco com horário abre detalhes (não edição)
    await page.getByTestId('timeline-block-habit').getByRole('button', { name: /Ver detalhes de Alongar manhã/ }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Alongar manhã' })).toBeVisible();
    await expect(page.locator('#habit-title')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Bloco sem horário (quando visível no mobile) também abre detalhes
    const untimed = page.getByTestId('timeline-untimed');
    if (await untimed.isVisible()) {
      await untimed.getByRole('button', { name: /^Ver detalhes de / }).first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.locator('#habit-title')).toHaveCount(0);
      await page.keyboard.press('Escape');
    }

    // Aba Hábitos abre detalhes ao clicar no card
    await page.getByRole('button', { name: 'Hábitos', exact: true }).last().click();
    await page.getByTestId('manage-habit-card').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('em 390x844 o modal é centralizado na viewport com margem lateral', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openWithExamples(page);
    await page.getByRole('button', { name: /^Ver detalhes de / }).first().click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;

    // Margem lateral >= 12px de cada lado
    expect(box.x).toBeGreaterThanOrEqual(12);
    expect(390 - (box.x + box.width)).toBeGreaterThanOrEqual(12);

    // Centro vertical próximo do centro da viewport (844 / 2 = 422)
    const centerY = box.y + box.height / 2;
    expect(Math.abs(centerY - 422)).toBeLessThanOrEqual(30);

    // Não encosta no fundo como bottom sheet
    expect(844 - (box.y + box.height)).toBeGreaterThanOrEqual(12);
  });

  test('clicar no corpo do card (fora do título e botões) abre detalhes em lista, bento, capas e hábito a evitar', async ({
    page
  }) => {
    await openWithExamples(page);

    // Adiciona um hábito a evitar para testar também
    await page.getByRole('button', { name: 'Criar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Hábito/ }).click();
    await page.locator('#habit-title').fill('Evitar refrigerante');
    await page.getByRole('radio', { name: 'Evitar hábito' }).click();
    await page.getByRole('button', { name: 'Criar Hábito' }).click();
    await expect(page.getByText('HÁBITOS DO DIA (5)')).toBeVisible();

    const progressBefore = await progressText(page).innerText();

    const setLayout = async (focusLayout: 'list' | 'bento' | 'gallery') => {
      await page.evaluate((layout) => {
        const raw = localStorage.getItem('mono_habits_settings_v1');
        const current = raw ? JSON.parse(raw) : {};
        localStorage.setItem('mono_habits_settings_v1', JSON.stringify({ ...current, focusLayout: layout }));
      }, focusLayout);
      await page.reload();
      await expect(page.getByText('HÁBITOS DO DIA (5)')).toBeVisible();
    };

    for (const layout of ['list', 'bento', 'gallery'] as const) {
      await setLayout(layout);
      const card = page.getByTestId('habit-card').first();
      const box = (await card.boundingBox())!;
      // Clica no corpo livre do card, longe do checkbox, título e botões de ação (incluindo áreas before:-inset)
      const pos =
        layout === 'gallery'
          ? { x: box.width / 2, y: 24 }
          : { x: box.width - 12, y: Math.min(box.height - 12, Math.max(12, box.height / 2)) };
      await card.click({ position: pos });

      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).not.toBeVisible();
      expect(await progressText(page).innerText()).toBe(progressBefore);
    }

    // Hábito a evitar: clicar no corpo do card também abre detalhes sem alterar o progresso
    const avoidCard = page.getByTestId('habit-card').filter({ hasText: 'Evitar refrigerante' });
    const avoidBox = (await avoidCard.boundingBox())!;
    await avoidCard.click({ position: { x: avoidBox.width / 2, y: 24 } });
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Evitar refrigerante' })).toBeVisible();
    await page.keyboard.press('Escape');
    expect(await progressText(page).innerText()).toBe(progressBefore);
  });

  test('com capa e descrição longa, Editar, Excluir e X ficam visíveis sem rolar em 390x844 e sobra área rolável em 390x600', async ({
    page
  }) => {
    await openWithExamples(page);
    await page.evaluate(() => {
      const raw = localStorage.getItem('mono_habits_data_v1');
      const habits = raw ? JSON.parse(raw) : [];
      habits[0].cover = { type: 'pattern', pattern: 'grid', tone: 'dark' };
      habits[0].description =
        'Manter o foco absoluto durante a manhã sem checar redes sociais, revisar metas do dia, respirar fundo antes de começar cada bloco de estudo.';
      habits[0].amountGoal = { type: 'count', target: 10, unit: 'páginas', step: 1 };
      localStorage.setItem('mono_habits_data_v1', JSON.stringify(habits));
    });
    await page.reload();

    // 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: /^Ver detalhes de / }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    for (const btn of [
      dialog.getByRole('button', { name: 'Fechar detalhes' }),
      dialog.getByRole('button', { name: 'Editar' }),
      dialog.getByRole('button', { name: 'Excluir', exact: true })
    ]) {
      const box = (await btn.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(844);
    }

    // 390x600: rodapé fixo continua visível e a área central rolável tem altura útil
    await page.setViewportSize({ width: 390, height: 600 });
    const bodyBox = (await page.getByTestId('habit-detail-body').boundingBox())!;
    expect(bodyBox.height).toBeGreaterThanOrEqual(200);

    const editBox = (await dialog.getByRole('button', { name: 'Editar' }).boundingBox())!;
    const deleteBox = (await dialog.getByRole('button', { name: 'Excluir', exact: true }).boundingBox())!;
    expect(editBox.y + editBox.height).toBeLessThanOrEqual(600);
    expect(deleteBox.y + deleteBox.height).toBeLessThanOrEqual(600);
  });

  test('contador Check-ins mostra apenas os check-ins do hábito aberto', async ({ page }) => {
    await page.goto('/');
    await page.getByText('Aceitar e começar').click();

    const createHabit = async (title: string) => {
      await page.getByRole('button', { name: 'Criar', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: /Hábito/ }).click();
      await page.locator('#habit-title').fill(title);
      await page.getByRole('button', { name: 'Criar Hábito' }).click();
      await expect(page.getByRole('button', { name: `Ver detalhes de ${title}` })).toBeVisible();
    };

    await createHabit('Hábito Alpha');
    await createHabit('Hábito Beta');

    // Marca apenas o primeiro hábito
    await page.getByRole('button', { name: 'Marcar Hábito Alpha' }).click();
    await expect(progressText(page)).toContainText('1 de 2 hábitos concluídos');

    const checkInsValue = (dialog: ReturnType<typeof page.getByRole>) =>
      dialog.getByText('Check-ins', { exact: true }).locator('..').locator('p').nth(1);

    // O primeiro hábito deve mostrar 1
    await page.getByRole('button', { name: 'Ver detalhes de Hábito Alpha' }).click();
    let dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(checkInsValue(dialog)).toHaveText('1');
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();

    // O segundo hábito nunca foi marcado e deve mostrar 0
    await page.getByRole('button', { name: 'Ver detalhes de Hábito Beta' }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(checkInsValue(dialog)).toHaveText('0');

    // Marcar o segundo hábito dentro do modal passa apenas ele para 1
    await dialog.getByRole('button', { name: 'Marcar Hábito Beta como feito' }).click();
    await expect(checkInsValue(dialog)).toHaveText('1');
    await page.keyboard.press('Escape');

    // O primeiro continua com 1 (não subiu para 2)
    await page.getByRole('button', { name: 'Ver detalhes de Hábito Alpha' }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(checkInsValue(dialog)).toHaveText('1');
  });

  test('botão de olho no modal mantém texto visível coerente com aria-label no modo discreto global', async ({
    page
  }) => {
    await openWithExamples(page);
    await page.getByRole('button', { name: 'Ativar modo discreto' }).click();
    await page.getByRole('button', { name: 'Ver detalhes de hábito oculto' }).first().click();

    const dialog = page.getByRole('dialog');
    const eyeBtn = dialog.getByRole('button', { name: /Título oculto pelo Modo Discreto/ });
    await expect(eyeBtn).toBeVisible();
    await expect(eyeBtn).toHaveAttribute(
      'aria-label',
      'Título oculto pelo Modo Discreto (manter oculto individualmente)'
    );
    await expect(eyeBtn).toHaveText('Manter oculto');

    // Clicar grava hideTitle=true e muda ambos os textos de forma coerente
    await eyeBtn.click();
    await expect(eyeBtn).toHaveAttribute(
      'aria-label',
      'Título oculto pelo Modo Discreto (desativar ocultação individual)'
    );
    await expect(eyeBtn).toHaveText('Liberar');

    // Clicar novamente remove a ocultação individual
    await eyeBtn.click();
    await expect(eyeBtn).toHaveAttribute(
      'aria-label',
      'Título oculto pelo Modo Discreto (manter oculto individualmente)'
    );
    await expect(eyeBtn).toHaveText('Manter oculto');
  });
});
