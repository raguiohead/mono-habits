import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  mergeTasks,
  executeTasksSync,
  applySyncResult,
  tasksToRemoveOnListSwitch
} from '../src/lib/tasksSync';
import { type PomoTask } from '../src/types/habit';
import { type GoogleTaskItem } from '../src/lib/googleTasksApi';

describe('Motor de sincronização bidirecional do Google Tasks (tasksSync.ts)', () => {
  const LIST_ID = 'test-list-123';

  it('cria tarefa no Google quando criada apenas localmente', () => {
    const localTasks: PomoTask[] = [
      {
        id: 'task-local-1',
        title: 'Estudar TypeScript',
        notes: 'Capítulo sobre tipos utilitários',
        estimatedPomos: 3,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0
      }
    ];
    const remoteItems: GoogleTaskItem[] = [];

    const plan = mergeTasks(localTasks, remoteItems, LIST_ID);

    expect(plan.toPushCreateRemote).toHaveLength(1);
    expect(plan.toPushCreateRemote[0].localTaskId).toBe('task-local-1');
    expect(plan.toPushCreateRemote[0].payload.title).toBe('Estudar TypeScript');
    expect(plan.toPushCreateRemote[0].payload.status).toBe('needsAction');
    expect(plan.toUpsertLocal).toHaveLength(0);
  });

  it('cria tarefa local quando criada no Google, com estimatedPomos = 1', () => {
    const localTasks: PomoTask[] = [];
    const remoteItems: GoogleTaskItem[] = [
      {
        id: 'gtask-remote-1',
        title: 'Comprar café',
        notes: 'Grãos torra média',
        status: 'needsAction',
        updated: '2026-11-02T12:00:00.000Z'
      }
    ];

    const plan = mergeTasks(localTasks, remoteItems, LIST_ID);

    expect(plan.toUpsertLocal).toHaveLength(1);
    const createdLocal = plan.toUpsertLocal[0];
    expect(createdLocal.title).toBe('Comprar café');
    expect(createdLocal.notes).toBe('Grãos torra média');
    expect(createdLocal.estimatedPomos).toBe(1);
    expect(createdLocal.done).toBe(false);
    expect(createdLocal.google).toEqual({
      listId: LIST_ID,
      taskId: 'gtask-remote-1',
      updated: '2026-11-02T12:00:00.000Z'
    });
  });

  it('conflito LWW: atualiza local quando o Google é mais recente, mantendo estimatedPomos e createdAt', () => {
    const localTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Título antigo',
        notes: 'Nota antiga',
        estimatedPomos: 4,
        done: false,
        createdAt: 1000,
        updatedAt: 2000,
        order: 2,
        google: {
          listId: LIST_ID,
          taskId: 'gtask-1',
          updated: '2026-11-02T10:00:00.000Z'
        }
      }
    ];

    const remoteItems: GoogleTaskItem[] = [
      {
        id: 'gtask-1',
        title: 'Título atualizado no Google',
        notes: 'Nota atualizada',
        status: 'completed',
        completed: '2026-11-02T12:30:00.000Z',
        updated: '2026-11-02T12:30:00.000Z' // Mais recente que 2000 ms
      }
    ];

    const plan = mergeTasks(localTasks, remoteItems, LIST_ID);

    expect(plan.toUpsertLocal).toHaveLength(1);
    const updated = plan.toUpsertLocal[0];
    expect(updated.title).toBe('Título atualizado no Google');
    expect(updated.notes).toBe('Nota atualizada');
    expect(updated.done).toBe(true);
    // Preserva estimatedPomos, order e createdAt locais!
    expect(updated.estimatedPomos).toBe(4);
    expect(updated.createdAt).toBe(1000);
    expect(updated.order).toBe(2);
    expect(plan.toPushUpdateRemote).toHaveLength(0);
  });

  it('conflito LWW: atualiza remoto quando o local é mais recente', () => {
    const localTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Título editado no app',
        estimatedPomos: 2,
        done: true,
        doneAt: new Date('2026-11-02T15:00:00.000Z').getTime(),
        createdAt: 1000,
        updatedAt: new Date('2026-11-02T15:00:00.000Z').getTime(), // Mais recente que 2026-11-01
        order: 0,
        google: {
          listId: LIST_ID,
          taskId: 'gtask-1',
          updated: '2026-11-01T00:00:00.000Z'
        }
      }
    ];

    const remoteItems: GoogleTaskItem[] = [
      {
        id: 'gtask-1',
        title: 'Título desatualizado',
        status: 'needsAction',
        updated: '2026-11-01T00:00:00.000Z'
      }
    ];

    const plan = mergeTasks(localTasks, remoteItems, LIST_ID);

    expect(plan.toPushUpdateRemote).toHaveLength(1);
    expect(plan.toPushUpdateRemote[0].googleTaskId).toBe('gtask-1');
    expect(plan.toPushUpdateRemote[0].payload.title).toBe('Título editado no app');
    expect(plan.toPushUpdateRemote[0].payload.status).toBe('completed');
    expect(plan.toUpsertLocal).toHaveLength(0);
  });

  it('exclusão local propaga para o Google', () => {
    const localTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Deletada no app',
        estimatedPomos: 1,
        done: false,
        deleted: true,
        createdAt: 1000,
        updatedAt: 3000,
        order: 0,
        google: {
          listId: LIST_ID,
          taskId: 'gtask-1',
          updated: '2026-11-02T10:00:00.000Z'
        }
      }
    ];

    const remoteItems: GoogleTaskItem[] = [
      {
        id: 'gtask-1',
        title: 'Deletada no app',
        status: 'needsAction',
        updated: '2026-11-02T10:00:00.000Z'
      }
    ];

    const plan = mergeTasks(localTasks, remoteItems, LIST_ID);

    expect(plan.toDeleteRemote).toEqual(['gtask-1']);
  });

  it('exclusão no Google gera tombstone local', () => {
    const localTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Ativa no app mas deletada no Google',
        estimatedPomos: 1,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0,
        google: {
          listId: LIST_ID,
          taskId: 'gtask-1',
          updated: '2026-11-02T10:00:00.000Z'
        }
      }
    ];

    const remoteItems: GoogleTaskItem[] = [
      {
        id: 'gtask-1',
        title: 'Ativa no app mas deletada no Google',
        status: 'needsAction',
        deleted: true,
        updated: '2026-11-02T11:00:00.000Z'
      }
    ];

    const plan = mergeTasks(localTasks, remoteItems, LIST_ID);

    expect(plan.toTombstoneLocal).toEqual(['task-1']);
  });

  it('tarefa concluída limpa no Google (hidden && status completed) é mantida como concluída localmente e tem vínculo removido sem tombstone', () => {
    const localTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Tarefa concluída e limpa',
        estimatedPomos: 2,
        done: true,
        doneAt: 1000,
        createdAt: 500,
        updatedAt: 1000,
        order: 0,
        google: {
          listId: LIST_ID,
          taskId: 'gtask-1',
          updated: '2026-11-02T10:00:00.000Z'
        }
      }
    ];

    const remoteItems: GoogleTaskItem[] = [
      {
        id: 'gtask-1',
        title: 'Tarefa concluída e limpa',
        status: 'completed',
        hidden: true,
        updated: '2026-11-02T11:00:00.000Z'
      }
    ];

    const plan = mergeTasks(localTasks, remoteItems, LIST_ID);

    // Não deve virar tombstone local!
    expect(plan.toTombstoneLocal).toHaveLength(0);
    // Deve ser atualizada localmente mantendo done: true e desvinculando o google
    expect(plan.toUpsertLocal).toHaveLength(1);
    const updated = plan.toUpsertLocal[0];
    expect(updated.id).toBe('task-1');
    expect(updated.done).toBe(true);
    expect(updated.google).toBeUndefined();
  });

  it('apenas remote.deleted: true vira tombstone local', () => {
    const localTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Tarefa deletada',
        estimatedPomos: 1,
        done: false,
        createdAt: 500,
        updatedAt: 1000,
        order: 0,
        google: {
          listId: LIST_ID,
          taskId: 'gtask-1',
          updated: '2026-11-02T10:00:00.000Z'
        }
      }
    ];

    const remoteItems: GoogleTaskItem[] = [
      {
        id: 'gtask-1',
        title: 'Tarefa deletada',
        status: 'needsAction',
        deleted: true,
        updated: '2026-11-02T11:00:00.000Z'
      }
    ];

    const plan = mergeTasks(localTasks, remoteItems, LIST_ID);
    expect(plan.toTombstoneLocal).toEqual(['task-1']);
    expect(plan.toUpsertLocal).toHaveLength(0);
  });
});

describe('executeTasksSync e alinhamento de updatedAt (anti ping-pong)', () => {
  const LIST_ID = 'test-list-123';
  const ACCESS_TOKEN = 'mock-access-token';
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('alinha local.updatedAt com created.updated retornado pelo Google após insertTask', async () => {
    const googleTimestamp = '2026-11-02T18:00:00.000Z';
    const localTasks: PomoTask[] = [
      {
        id: 'local-1',
        title: 'Nova tarefa local',
        estimatedPomos: 2,
        done: false,
        createdAt: 1000,
        updatedAt: 1000,
        order: 0
      }
    ];

    globalThis.fetch = vi.fn().mockImplementation(async (url: string, opts?: RequestInit) => {
      if (url.includes('/tasks?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [] })
        };
      }
      if (opts?.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'gtask-new',
            title: 'Nova tarefa local',
            status: 'needsAction',
            updated: googleTimestamp
          })
        };
      }
      return { ok: false, status: 404 };
    });

    const result = await executeTasksSync({
      listId: LIST_ID,
      accessToken: ACCESS_TOKEN,
      localTasks
    });

    expect(result.nextTasks).toHaveLength(1);
    const synced = result.nextTasks[0];
    expect(synced.id).toBe('local-1');
    expect(synced.google).toEqual({
      listId: LIST_ID,
      taskId: 'gtask-new',
      updated: googleTimestamp
    });
    expect(synced.updatedAt).toBe(new Date(googleTimestamp).getTime());
  });

  it('alinha local.updatedAt com updated.updated retornado pelo Google após patchTask', async () => {
    const googleTimestamp = '2026-11-02T19:00:00.000Z';
    const localTasks: PomoTask[] = [
      {
        id: 'local-1',
        title: 'Tarefa editada localmente',
        estimatedPomos: 2,
        done: true,
        doneAt: new Date('2026-11-02T16:00:00.000Z').getTime(),
        createdAt: 1000,
        updatedAt: new Date('2026-11-02T16:00:00.000Z').getTime(),
        order: 0,
        google: {
          listId: LIST_ID,
          taskId: 'gtask-1',
          updated: '2026-11-01T00:00:00.000Z'
        }
      }
    ];

    globalThis.fetch = vi.fn().mockImplementation(async (url: string, opts?: RequestInit) => {
      if (url.includes('/tasks?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: 'gtask-1',
                title: 'Título antigo',
                status: 'needsAction',
                updated: '2026-11-01T00:00:00.000Z'
              }
            ]
          })
        };
      }
      if (opts?.method === 'PATCH') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'gtask-1',
            title: 'Tarefa editada localmente',
            status: 'completed',
            updated: googleTimestamp
          })
        };
      }
      return { ok: false, status: 404 };
    });

    const result = await executeTasksSync({
      listId: LIST_ID,
      accessToken: ACCESS_TOKEN,
      localTasks
    });

    expect(result.nextTasks).toHaveLength(1);
    const synced = result.nextTasks[0];
    expect(synced.id).toBe('local-1');
    expect(synced.updatedAt).toBe(new Date(googleTimestamp).getTime());
    expect(synced.google?.updated).toBe(googleTimestamp);
  });
});

describe('applySyncResult (prevenção de condição de corrida)', () => {
  it('preserva edição local concorrente feita durante as chamadas de rede do sync', () => {
    const syncStartedAt = 10000;

    const currentTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Título editado pelo usuário durante o sync',
        estimatedPomos: 3,
        done: false,
        createdAt: 1000,
        updatedAt: 12000, // Maior que syncStartedAt (edição concorrente)
        order: 0,
        google: {
          listId: 'l-1',
          taskId: 'g-1',
          updated: '2026-11-02T10:00:00.000Z'
        }
      }
    ];

    const syncedTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Título antigo vindo do snapshot do sync',
        estimatedPomos: 1,
        done: false,
        createdAt: 1000,
        updatedAt: 9000,
        order: 0,
        google: {
          listId: 'l-1',
          taskId: 'g-1',
          updated: '2026-11-02T10:00:00.000Z'
        }
      }
    ];

    const { mergedTasks, changedTasks } = applySyncResult(currentTasks, syncedTasks, syncStartedAt);

    expect(mergedTasks).toHaveLength(1);
    expect(mergedTasks[0].title).toBe('Título editado pelo usuário durante o sync');
    expect(mergedTasks[0].estimatedPomos).toBe(3);
    expect(mergedTasks[0].updatedAt).toBe(12000);
    expect(changedTasks).toHaveLength(0);
  });

  it('preserva tarefas novas criadas localmente durante o sync', () => {
    const syncStartedAt = 10000;

    const currentTasks: PomoTask[] = [
      {
        id: 'task-nova-local',
        title: 'Criada enquanto o sync rodava',
        estimatedPomos: 1,
        done: false,
        createdAt: 11000,
        updatedAt: 11000,
        order: 1
      }
    ];

    const syncedTasks: PomoTask[] = [];

    const { mergedTasks } = applySyncResult(currentTasks, syncedTasks, syncStartedAt);

    expect(mergedTasks).toHaveLength(1);
    expect(mergedTasks[0].id).toBe('task-nova-local');
  });

  it('adota versão do sync e registra em changedTasks quando não houve conflito concorrente', () => {
    const syncStartedAt = 10000;

    const currentTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Título antigo',
        estimatedPomos: 2,
        done: false,
        createdAt: 1000,
        updatedAt: 8000, // Menor que syncStartedAt
        order: 0
      }
    ];

    const syncedTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Título atualizado no Google',
        estimatedPomos: 2,
        done: true,
        doneAt: 9500,
        createdAt: 1000,
        updatedAt: 9500,
        order: 0,
        google: {
          listId: 'l-1',
          taskId: 'g-1',
          updated: '2026-11-02T11:00:00.000Z'
        }
      }
    ];

    const { mergedTasks, changedTasks } = applySyncResult(currentTasks, syncedTasks, syncStartedAt);

    expect(mergedTasks).toHaveLength(1);
    expect(mergedTasks[0].title).toBe('Título atualizado no Google');
    expect(mergedTasks[0].done).toBe(true);
    expect(changedTasks).toHaveLength(1);
    expect(changedTasks[0].id).toBe('task-1');
  });

  it('inclui nova tarefa criada no Google e a reporta em changedTasks para persistência', () => {
    const syncStartedAt = 10000;

    const currentTasks: PomoTask[] = [];

    const syncedTasks: PomoTask[] = [
      {
        id: 'task-remota-1',
        title: 'Criada no Google Tasks Web',
        estimatedPomos: 1,
        done: false,
        createdAt: 9000,
        updatedAt: 9000,
        order: 0,
        google: {
          listId: 'l-1',
          taskId: 'g-remota',
          updated: '2026-11-02T11:00:00.000Z'
        }
      }
    ];

    const { mergedTasks, changedTasks } = applySyncResult(currentTasks, syncedTasks, syncStartedAt);

    expect(mergedTasks).toHaveLength(1);
    expect(mergedTasks[0].id).toBe('task-remota-1');
    expect(changedTasks).toHaveLength(1);
    expect(changedTasks[0].id).toBe('task-remota-1');
  });

  it('copia o campo google para tarefa editada localmente durante o sync se ela ainda não tinha vínculo, evitando duplicação', () => {
    const syncStartedAt = 10000;

    // Tarefa criada localmente sem google antes do sync, editada concorrentemente durante o sync
    const currentTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Título atualizado localmente enquanto sincronizava',
        estimatedPomos: 4,
        done: false,
        createdAt: 5000,
        updatedAt: 12000, // Editada durante o sync (12000 > 10000)
        order: 0
      }
    ];

    // O sync executou insertTask no Google e retornou o vínculo gerado
    const syncedTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Título antigo',
        estimatedPomos: 2,
        done: false,
        createdAt: 5000,
        updatedAt: 10500,
        order: 0,
        google: {
          listId: 'l-1',
          taskId: 'gtask-recem-criada',
          updated: '2026-11-02T12:00:00.000Z'
        }
      }
    ];

    const { mergedTasks, changedTasks } = applySyncResult(currentTasks, syncedTasks, syncStartedAt);

    expect(mergedTasks).toHaveLength(1);
    const merged = mergedTasks[0];
    // Preserva a edição local:
    expect(merged.title).toBe('Título atualizado localmente enquanto sincronizava');
    expect(merged.estimatedPomos).toBe(4);
    expect(merged.updatedAt).toBe(12000);
    // Mas recebe o vínculo google gerado pelo sync:
    expect(merged.google).toEqual({
      listId: 'l-1',
      taskId: 'gtask-recem-criada',
      updated: '2026-11-02T12:00:00.000Z'
    });
    // Deve ser incluída em changedTasks para persistir o novo vínculo google:
    expect(changedTasks).toHaveLength(1);
    expect(changedTasks[0].id).toBe('task-1');
    expect(changedTasks[0].google?.taskId).toBe('gtask-recem-criada');
  });

  it('retorna mergedTasks com todas as tarefas locais intactas de forma síncrona sem risco de apagar o storage', () => {
    const syncStartedAt = 10000;

    const currentTasks: PomoTask[] = [
      {
        id: 'task-1',
        title: 'Tarefa Existente 1',
        estimatedPomos: 2,
        done: false,
        createdAt: 5000,
        updatedAt: 5000,
        order: 0
      },
      {
        id: 'task-2',
        title: 'Tarefa Existente 2',
        estimatedPomos: 1,
        done: true,
        doneAt: 6000,
        createdAt: 4000,
        updatedAt: 6000,
        order: 1
      }
    ];

    const syncedTasks: PomoTask[] = currentTasks.map((t) => ({ ...t }));

    const { mergedTasks, changedTasks } = applySyncResult(currentTasks, syncedTasks, syncStartedAt);

    expect(mergedTasks).toHaveLength(2);
    expect(mergedTasks.map((t) => t.id)).toEqual(['task-1', 'task-2']);
    // Nenhuma mudança em relação ao estado inicial -> changedTasks vazio (sem escritas no Firestore)
    expect(changedTasks).toHaveLength(0);
  });

  it('não gera nenhuma chave com valor undefined ao importar do Google Tasks uma tarefa sem notas ou não concluída', () => {
    const listId = 'test-list-123';
    const localTasks: PomoTask[] = [];
    const remoteItems: GoogleTaskItem[] = [
      {
        id: 'gtask-no-notes',
        title: 'Tarefa vinda do Google sem notas',
        status: 'needsAction',
        updated: '2026-11-02T15:00:00.000Z'
      }
    ];

    const plan = mergeTasks(localTasks, remoteItems, listId);
    expect(plan.toUpsertLocal).toHaveLength(1);
    const importedTask = plan.toUpsertLocal[0];

    expect('notes' in importedTask).toBe(false);
    expect('doneAt' in importedTask).toBe(false);
    expect(Object.values(importedTask)).not.toContain(undefined);

    const { mergedTasks, changedTasks } = applySyncResult(localTasks, plan.toUpsertLocal, Date.now());
    expect(mergedTasks).toHaveLength(1);
    expect(Object.values(mergedTasks[0])).not.toContain(undefined);
    expect('notes' in mergedTasks[0]).toBe(false);
    expect('doneAt' in mergedTasks[0]).toBe(false);
    expect('notes' in changedTasks[0]).toBe(false);
  });

  describe('defesa contra duplicação de tarefas de listas diferentes (mergeTasks & tasksToRemoveOnListSwitch)', () => {
    it('(a) tarefa vinculada a outra lista não é criada na lista atual e é totalmente ignorada no merge', () => {
      const currentListId = 'tasks';
      const localTasks: PomoTask[] = [
        {
          id: 'task-work-1',
          title: 'Padronizar respostas do ServiceDesk',
          notes: 'Criar templates no Zendesk',
          estimatedPomos: 2,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 0,
          google: {
            listId: 'work',
            taskId: 'gtask-work-sd',
            updated: '2026-11-02T10:00:00.000Z'
          }
        },
        {
          id: 'task-work-deleted',
          title: 'Tarefa antiga deletada em outra lista',
          estimatedPomos: 1,
          done: true,
          deleted: true,
          createdAt: 1000,
          updatedAt: 2000,
          order: 1,
          google: {
            listId: 'work',
            taskId: 'gtask-work-del',
            updated: '2026-11-02T10:00:00.000Z'
          }
        }
      ];

      const remoteItems: GoogleTaskItem[] = [];
      const plan = mergeTasks(localTasks, remoteItems, currentListId);

      // Não deve tentar criar nenhuma dessas tarefas na lista atual "tasks"
      expect(plan.toPushCreateRemote).toHaveLength(0);
      // Não deve sofrer nenhuma mutação
      expect(plan.toTombstoneLocal).toHaveLength(0);
      expect(plan.toUpsertLocal).toHaveLength(0);
      expect(plan.toPushUpdateRemote).toHaveLength(0);
      expect(plan.toDeleteRemote).toHaveLength(0);
    });

    it('(b) tarefa local sem vínculo com o Google é criada na lista atual', () => {
      const currentListId = 'tasks';
      const localTasks: PomoTask[] = [
        {
          id: 'task-local-unlinked',
          title: 'Comprar café especial',
          notes: 'Grãos torra média',
          estimatedPomos: 1,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 0
          // sem google
        },
        {
          id: 'task-other-list',
          title: 'Relatório Q3 da outra lista',
          estimatedPomos: 3,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 1,
          google: {
            listId: 'work',
            taskId: 'gtask-work-q3',
            updated: '2026-11-02T10:00:00.000Z'
          }
        }
      ];

      const remoteItems: GoogleTaskItem[] = [];
      const plan = mergeTasks(localTasks, remoteItems, currentListId);

      // Apenas a tarefa local sem vínculo entra em toPushCreateRemote
      expect(plan.toPushCreateRemote).toHaveLength(1);
      expect(plan.toPushCreateRemote[0].localTaskId).toBe('task-local-unlinked');
      expect(plan.toPushCreateRemote[0].payload.title).toBe('Comprar café especial');
    });

    it('(c) função pura tasksToRemoveOnListSwitch remove apenas tarefas de outra lista e preserva tarefas locais sem vínculo e tarefas da mesma lista', () => {
      const tasks: PomoTask[] = [
        {
          id: 'task-work-1',
          title: 'Tarefa da lista antiga Work',
          estimatedPomos: 2,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 0,
          google: {
            listId: 'work',
            taskId: 'gtask-1',
            updated: '2026-11-02T10:00:00.000Z'
          }
        },
        {
          id: 'task-personal-1',
          title: 'Tarefa de uma lista terceira Personal',
          estimatedPomos: 1,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 1,
          google: {
            listId: 'personal',
            taskId: 'gtask-2',
            updated: '2026-11-02T10:00:00.000Z'
          }
        },
        {
          id: 'task-unlinked-1',
          title: 'Tarefa local criada no app (sem vínculo)',
          estimatedPomos: 1,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 2
        },
        {
          id: 'task-already-in-target',
          title: 'Tarefa que já pertence à nova lista conectada',
          estimatedPomos: 3,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 3,
          google: {
            listId: 'tasks',
            taskId: 'gtask-target-3',
            updated: '2026-11-02T10:00:00.000Z'
          }
        },
        {
          id: 'task-work-completed',
          title: 'Tarefa concluída da lista antiga Work',
          estimatedPomos: 1,
          done: true,
          doneAt: 1500,
          createdAt: 1000,
          updatedAt: 1500,
          order: 4,
          google: {
            listId: 'work',
            taskId: 'gtask-4',
            updated: '2026-11-02T10:00:00.000Z'
          }
        },
        {
          id: 'task-work-tombstone',
          title: 'Tarefa com tombstone da lista antiga Work',
          estimatedPomos: 1,
          done: false,
          deleted: true,
          createdAt: 1000,
          updatedAt: 1500,
          order: 5,
          google: {
            listId: 'work',
            taskId: 'gtask-5',
            updated: '2026-11-02T10:00:00.000Z'
          }
        }
      ];

      const toRemove = tasksToRemoveOnListSwitch(tasks, 'tasks');

      // Deve retornar exatamente as tarefas vinculadas a listas diferentes de "tasks":
      // task-work-1, task-personal-1, task-work-completed, task-work-tombstone
      expect(toRemove.map((t) => t.id)).toEqual([
        'task-work-1',
        'task-personal-1',
        'task-work-completed',
        'task-work-tombstone'
      ]);

      // Preservou a local sem vínculo e a que já pertencia a "tasks"
      expect(toRemove.some((t) => t.id === 'task-unlinked-1')).toBe(false);
      expect(toRemove.some((t) => t.id === 'task-already-in-target')).toBe(false);
    });
  });

  describe('ida e volta de dueDate com o Google Tasks preservando dueTime local', () => {
    const LIST_ID = 'test-list-due';

    it('envia dueDate como ISO midnight UTC ao criar tarefa no Google Tasks', () => {
      const localTasks: PomoTask[] = [
        {
          id: 'task-due-create',
          title: 'Estudar Tera',
          dueDate: '2026-12-15',
          dueTime: '19:00',
          estimatedPomos: 2,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 0
        }
      ];

      const plan = mergeTasks(localTasks, [], LIST_ID);
      expect(plan.toPushCreateRemote).toHaveLength(1);
      expect(plan.toPushCreateRemote[0].payload.due).toBe('2026-12-15T00:00:00.000Z');
    });

    it('envia due atualizado (ou null ao remover data) quando local é mais recente', () => {
      const localTasks: PomoTask[] = [
        {
          id: 'task-due-update',
          title: 'Revisar slides',
          dueDate: '2026-12-18',
          dueTime: '09:00',
          estimatedPomos: 2,
          done: false,
          createdAt: 1000,
          updatedAt: new Date('2026-12-14T15:00:00.000Z').getTime(),
          order: 0,
          google: {
            listId: LIST_ID,
            taskId: 'gtask-due-1',
            updated: '2026-12-14T10:00:00.000Z'
          }
        },
        {
          id: 'task-due-cleared',
          title: 'Sem prazo agora',
          estimatedPomos: 1,
          done: false,
          createdAt: 1000,
          updatedAt: new Date('2026-12-14T15:00:00.000Z').getTime(),
          order: 1,
          google: {
            listId: LIST_ID,
            taskId: 'gtask-due-2',
            updated: '2026-12-14T10:00:00.000Z'
          }
        }
      ];

      const remoteItems: GoogleTaskItem[] = [
        {
          id: 'gtask-due-1',
          title: 'Revisar slides',
          due: '2026-12-15T00:00:00.000Z',
          status: 'needsAction',
          updated: '2026-12-14T10:00:00.000Z'
        },
        {
          id: 'gtask-due-2',
          title: 'Sem prazo agora',
          due: '2026-12-16T00:00:00.000Z',
          status: 'needsAction',
          updated: '2026-12-14T10:00:00.000Z'
        }
      ];

      const plan = mergeTasks(localTasks, remoteItems, LIST_ID);
      expect(plan.toPushUpdateRemote).toHaveLength(2);
      const u1 = plan.toPushUpdateRemote.find((u) => u.googleTaskId === 'gtask-due-1');
      const u2 = plan.toPushUpdateRemote.find((u) => u.googleTaskId === 'gtask-due-2');
      expect(u1?.payload.due).toBe('2026-12-18T00:00:00.000Z');
      expect(u2?.payload.due).toBeNull();
    });

    it('importa due do Google Tasks como dueDate YYYY-MM-DD em tarefa remota nova', () => {
      const remoteItems: GoogleTaskItem[] = [
        {
          id: 'gtask-from-google',
          title: 'Dentista',
          due: '2026-12-22T00:00:00.000Z',
          status: 'needsAction',
          updated: '2026-12-14T12:00:00.000Z'
        }
      ];

      const plan = mergeTasks([], remoteItems, LIST_ID);
      expect(plan.toUpsertLocal).toHaveLength(1);
      expect(plan.toUpsertLocal[0].dueDate).toBe('2026-12-22');
      expect(plan.toUpsertLocal[0].dueTime).toBeUndefined();
    });

    it('preserva dueTime local quando o Google é mais recente e mantém data (mesmo sem hora na API)', () => {
      const localTasks: PomoTask[] = [
        {
          id: 'task-keep-time',
          title: 'Estudar Tera',
          dueDate: '2026-12-15',
          dueTime: '19:00',
          estimatedPomos: 3,
          done: false,
          createdAt: 1000,
          updatedAt: new Date('2026-12-14T10:00:00.000Z').getTime(),
          order: 0,
          google: {
            listId: LIST_ID,
            taskId: 'gtask-keep-time',
            updated: '2026-12-14T10:00:00.000Z'
          }
        }
      ];

      const remoteItems: GoogleTaskItem[] = [
        {
          id: 'gtask-keep-time',
          title: 'Estudar Tera (editado no Google)',
          due: '2026-12-16T00:00:00.000Z',
          status: 'needsAction',
          updated: '2026-12-14T14:00:00.000Z'
        }
      ];

      const plan = mergeTasks(localTasks, remoteItems, LIST_ID);
      expect(plan.toUpsertLocal).toHaveLength(1);
      expect(plan.toUpsertLocal[0].title).toBe('Estudar Tera (editado no Google)');
      expect(plan.toUpsertLocal[0].dueDate).toBe('2026-12-16');
      expect(plan.toUpsertLocal[0].dueTime).toBe('19:00');
    });

    it('não perde dueTime local durante executeTasksSync após push para o Google', async () => {
      const originalFetch = globalThis.fetch;
      const googleTimestamp = '2026-12-14T18:00:00.000Z';
      const localTasks: PomoTask[] = [
        {
          id: 'local-due-rt',
          title: 'Estudar Tera',
          dueDate: '2026-12-15',
          dueTime: '19:00',
          estimatedPomos: 2,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 0
        }
      ];

      let sentBody: Record<string, unknown> | undefined;
      globalThis.fetch = vi.fn().mockImplementation(async (url: string, opts?: RequestInit) => {
        if (url.includes('/tasks?')) {
          return { ok: true, status: 200, json: async () => ({ items: [] }) };
        }
        if (opts?.method === 'POST') {
          sentBody = JSON.parse(String(opts.body));
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: 'gtask-due-rt',
              title: 'Estudar Tera',
              due: '2026-12-15T00:00:00.000Z',
              status: 'needsAction',
              updated: googleTimestamp
            })
          };
        }
        return { ok: false, status: 404 };
      });

      try {
        const result = await executeTasksSync({
          listId: LIST_ID,
          accessToken: 'tok',
          localTasks
        });
        expect(sentBody?.due).toBe('2026-12-15T00:00:00.000Z');
        expect(result.nextTasks[0].dueDate).toBe('2026-12-15');
        expect(result.nextTasks[0].dueTime).toBe('19:00');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  describe('operações de reabertura, limpeza de campos e tarefa sem data', () => {
    const LIST_ID = 'test-list-reopen';

    it('reabre tarefa concluída no app quando Google é mais recente e está needsAction', () => {
      const localTasks: PomoTask[] = [
        {
          id: 'task-reopen-1',
          title: 'Revisar PR',
          estimatedPomos: 2,
          done: true,
          doneAt: new Date('2026-11-01T10:00:00.000Z').getTime(),
          createdAt: 1000,
          updatedAt: new Date('2026-11-01T10:00:00.000Z').getTime(),
          order: 0,
          google: {
            listId: LIST_ID,
            taskId: 'gtask-reopen-1',
            updated: '2026-11-01T10:00:00.000Z'
          }
        }
      ];

      const remoteItems: GoogleTaskItem[] = [
        {
          id: 'gtask-reopen-1',
          title: 'Revisar PR',
          status: 'needsAction',
          updated: '2026-11-02T10:00:00.000Z'
        }
      ];

      const plan = mergeTasks(localTasks, remoteItems, LIST_ID);
      expect(plan.toUpsertLocal).toHaveLength(1);
      expect(plan.toUpsertLocal[0].done).toBe(false);
      expect(plan.toUpsertLocal[0].doneAt).toBeUndefined();
    });

    it('envia status needsAction e completed: null ao reabrir tarefa localmente', () => {
      const localTasks: PomoTask[] = [
        {
          id: 'task-reopen-local',
          title: 'Enviar relatório',
          estimatedPomos: 1,
          done: false,
          createdAt: 1000,
          updatedAt: new Date('2026-11-03T10:00:00.000Z').getTime(),
          order: 0,
          google: {
            listId: LIST_ID,
            taskId: 'gtask-reopen-local',
            updated: '2026-11-01T10:00:00.000Z'
          }
        }
      ];

      const remoteItems: GoogleTaskItem[] = [
        {
          id: 'gtask-reopen-local',
          title: 'Enviar relatório',
          status: 'completed',
          completed: '2026-11-01T10:00:00.000Z',
          updated: '2026-11-01T10:00:00.000Z'
        }
      ];

      const plan = mergeTasks(localTasks, remoteItems, LIST_ID);
      expect(plan.toPushUpdateRemote).toHaveLength(1);
      expect(plan.toPushUpdateRemote[0].payload.status).toBe('needsAction');
      expect(plan.toPushUpdateRemote[0].payload.completed).toBeNull();
    });

    it('limpa notas e data localmente quando o Google remove esses campos em edição mais recente', () => {
      const localTasks: PomoTask[] = [
        {
          id: 'task-clear-fields',
          title: 'Planejar viagem',
          notes: 'Nota antiga',
          dueDate: '2026-12-20',
          dueTime: '09:30',
          estimatedPomos: 2,
          done: false,
          createdAt: 1000,
          updatedAt: new Date('2026-11-01T10:00:00.000Z').getTime(),
          order: 0,
          google: {
            listId: LIST_ID,
            taskId: 'gtask-clear-fields',
            updated: '2026-11-01T10:00:00.000Z'
          }
        }
      ];

      const remoteItems: GoogleTaskItem[] = [
        {
          id: 'gtask-clear-fields',
          title: 'Planejar viagem',
          status: 'needsAction',
          updated: '2026-11-02T10:00:00.000Z'
        }
      ];

      const plan = mergeTasks(localTasks, remoteItems, LIST_ID);
      expect(plan.toUpsertLocal).toHaveLength(1);
      const updated = plan.toUpsertLocal[0];
      expect(updated.notes).toBeUndefined();
      expect(updated.dueDate).toBeUndefined();
      expect(updated.dueTime).toBeUndefined();
    });

    it('cria tarefa sem data no Google sem enviar o campo due', () => {
      const localTasks: PomoTask[] = [
        {
          id: 'task-no-date',
          title: 'Ler artigo',
          estimatedPomos: 1,
          done: false,
          createdAt: 1000,
          updatedAt: 1000,
          order: 0
        }
      ];

      const plan = mergeTasks(localTasks, [], LIST_ID);
      expect(plan.toPushCreateRemote).toHaveLength(1);
      expect(plan.toPushCreateRemote[0].payload.due).toBeUndefined();
    });

    it('executa create, update e delete simultâneos em um único executeTasksSync', async () => {
      const originalFetch = globalThis.fetch;
      const calls: { method: string; url: string }[] = [];

      const localTasks: PomoTask[] = [
        {
          id: 'local-new',
          title: 'Nova local',
          estimatedPomos: 1,
          done: false,
          createdAt: 1000,
          updatedAt: 2000,
          order: 0
        },
        {
          id: 'local-edit',
          title: 'Editada local',
          notes: 'Detalhe novo',
          estimatedPomos: 2,
          done: false,
          createdAt: 1000,
          updatedAt: new Date('2026-11-03T10:00:00.000Z').getTime(),
          order: 1,
          google: {
            listId: LIST_ID,
            taskId: 'gtask-edit',
            updated: '2026-11-01T10:00:00.000Z'
          }
        },
        {
          id: 'local-del',
          title: 'Excluir no Google',
          estimatedPomos: 1,
          done: false,
          deleted: true,
          createdAt: 1000,
          updatedAt: new Date('2026-11-03T10:00:00.000Z').getTime(),
          order: 2,
          google: {
            listId: LIST_ID,
            taskId: 'gtask-del',
            updated: '2026-11-01T10:00:00.000Z'
          }
        }
      ];

      globalThis.fetch = vi.fn().mockImplementation(async (url: string, opts?: RequestInit) => {
        const method = opts?.method ?? 'GET';
        calls.push({ method, url });
        if (method === 'GET' && url.includes('/tasks?')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [
                {
                  id: 'gtask-edit',
                  title: 'Antiga remota',
                  status: 'needsAction',
                  updated: '2026-11-01T10:00:00.000Z'
                },
                {
                  id: 'gtask-del',
                  title: 'Excluir no Google',
                  status: 'needsAction',
                  updated: '2026-11-01T10:00:00.000Z'
                },
                {
                  id: 'gtask-remote-new',
                  title: 'Criada no Google',
                  status: 'needsAction',
                  updated: '2026-11-02T10:00:00.000Z'
                }
              ]
            })
          };
        }
        if (method === 'POST') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: 'gtask-created-1',
              title: 'Nova local',
              status: 'needsAction',
              updated: '2026-11-03T11:00:00.000Z'
            })
          };
        }
        if (method === 'PATCH') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: 'gtask-edit',
              title: 'Editada local',
              notes: 'Detalhe novo',
              status: 'needsAction',
              updated: '2026-11-03T11:00:00.000Z'
            })
          };
        }
        if (method === 'DELETE') {
          return { ok: true, status: 204 };
        }
        return { ok: false, status: 404 };
      });

      try {
        const res = await executeTasksSync({
          listId: LIST_ID,
          accessToken: 'tok',
          localTasks
        });
        expect(calls.some((c) => c.method === 'POST')).toBe(true);
        expect(calls.some((c) => c.method === 'PATCH' && c.url.includes('gtask-edit'))).toBe(true);
        expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('gtask-del'))).toBe(true);
        expect(res.nextTasks.some((t) => t.title === 'Criada no Google')).toBe(true);
        expect(res.nextTasks.find((t) => t.id === 'local-new')?.google?.taskId).toBe(
          'gtask-created-1'
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });
});
