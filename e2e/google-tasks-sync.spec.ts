import { test, expect, openWithExamples } from './helpers';

const SETTINGS_KEY = 'mono_habits_settings_v1';
const CONNECTED_LIST = { listId: 'list-e2e-1', listTitle: 'Minhas tarefas' };

test.describe('Google Tasks sync (web)', () => {
  test('mostra "Sincronização pausada · Reconectar" sem token e reconecta em um toque sem popup automático', async ({
    page
  }) => {
    let oauthCalls = 0;

    await page.addInitScript((list) => {
      const existing = localStorage.getItem('mono_habits_settings_v1');
      const parsed = existing ? JSON.parse(existing) : {};
      localStorage.setItem(
        'mono_habits_settings_v1',
        JSON.stringify({
          ...parsed,
          googleTasks: { listId: list.listId, listTitle: list.listTitle }
        })
      );

      (window as any).__oauthCalls = 0;
      (window as any).google = {
        accounts: {
          oauth2: {
            initTokenClient: (config: any) => ({
              requestAccessToken: () => {
                (window as any).__oauthCalls += 1;
                config.callback({ access_token: 'e2e-fake-token', expires_in: 3600 });
              }
            })
          }
        }
      };
    }, CONNECTED_LIST);

    await page.route('https://tasks.googleapis.com/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (method === 'GET' && url.includes(`/lists/${CONNECTED_LIST.listId}/tasks`)) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                id: 'gtask-remote-e2e-1',
                title: 'Tarefa vinda do Google',
                status: 'needsAction',
                updated: '2026-06-10T10:00:00.000Z'
              }
            ]
          })
        });
        return;
      }

      await route.fulfill({ status: 404, body: '{}' });
    });

    await openWithExamples(page);

    // Nenhum popup OAuth deve ser aberto automaticamente ao carregar o app
    oauthCalls = await page.evaluate(() => (window as any).__oauthCalls);
    expect(oauthCalls).toBe(0);

    // Vai para a aba Pomo e verifica o estado discreto de sync pausado
    await page.getByRole('button', { name: 'Pomo', exact: true }).last().click();
    const pausedBtn = page.getByRole('button', { name: /Sincronização pausada · Reconectar/i });
    await expect(pausedBtn).toBeVisible();

    // Abre Configurações > Integrações e verifica "Nunca" + banner pausado
    await page.getByRole('button', { name: /Configurações/i }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Integrações/i }).first().click();
    await expect(dialog.getByText('LISTA CONECTADA:')).toBeVisible();
    await expect(dialog.getByText(CONNECTED_LIST.listTitle)).toBeVisible();
    await expect(dialog.getByText('Nunca')).toBeVisible();
    const reconnectBtn = dialog.getByRole('button', { name: /Sincronização pausada/i });
    await expect(reconnectBtn).toBeVisible();

    // Clique do usuário em "Reconectar": abre o stub OAuth e sincroniza na hora
    await reconnectBtn.click();
    await expect.poll(() => page.evaluate(() => (window as any).__oauthCalls)).toBe(1);

    // Após sync bem-sucedido, lastSyncAt é atualizado e o aviso desaparece
    await expect(dialog.getByText('Agora mesmo')).toBeVisible();
    await expect(dialog.getByText('Sincronização pausada')).toBeHidden();

    // Fecha configurações e confirma que a tarefa do Google apareceu na aba Pomo
    await dialog.getByRole('button', { name: /Fechar/i }).first().click();
    await expect(page.getByTestId('task-row').getByText('Tarefa vinda do Google')).toBeVisible();

    // Garante que o lastSyncAt foi persistido em localStorage
    const saved = await page.evaluate((key) => localStorage.getItem(key), SETTINGS_KEY);
    expect(saved).toBeTruthy();
    expect(JSON.parse(saved!).googleTasks.lastSyncAt).toBeGreaterThan(0);
  });
});
