import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HIDDEN_LABEL } from '@/lib/discreet';
import { createMonoHabitsServer } from '../src/server.js';
import { InMemoryStore } from './helpers/inMemoryStore.js';

function parseTextJson(result: unknown): Record<string, unknown> {
  const content = (result as { content: Array<{ type: string; text: string }> }).content;
  return JSON.parse(content[0].text) as Record<string, unknown>;
}

describe('MCP tools (unitários via InMemoryTransport)', () => {
  let store: InMemoryStore;
  let client: Client;
  let closeAll: () => Promise<void>;
  const fixedNow = new Date(2026, 11, 20, 10, 0, 0); // 2026-12-20 10:00 local

  async function connect(showHidden = false) {
    const server = createMonoHabitsServer({
      store,
      showHidden,
      clock: () => fixedNow
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: 'test-client', version: '1.0.0' });
    await Promise.all([server.connect(serverTransport), c.connect(clientTransport)]);
    return {
      client: c,
      close: async () => {
        await c.close();
        await server.close();
      }
    };
  }

  beforeEach(async () => {
    store = new InMemoryStore();
    const conn = await connect(false);
    client = conn.client;
    closeAll = conn.close;
  });

  afterEach(async () => {
    await closeAll();
  });

  it('lista todas as 20 ferramentas esperadas com annotations corretas', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'add_habit_progress',
      'check_in_habit',
      'complete_task',
      'create_habit',
      'create_task',
      'delete_task',
      'get_habit',
      'get_stats',
      'get_today',
      'list_habit_icons',
      'list_habits',
      'list_pomo_sessions',
      'list_tasks',
      'log_slip',
      'reopen_task',
      'replan_tasks',
      'set_habit_progress',
      'uncheck_habit',
      'undo_slip',
      'update_task'
    ]);

    const getToday = tools.find((t) => t.name === 'get_today');
    expect(getToday?.annotations?.readOnlyHint).toBe(true);
    const deleteTask = tools.find((t) => t.name === 'delete_task');
    expect(deleteTask?.annotations?.destructiveHint).toBe(true);
    const checkIn = tools.find((t) => t.name === 'check_in_habit');
    expect(checkIn?.annotations?.idempotentHint).toBe(true);
  });

  it('mascara títulos de hábitos ocultos por padrão e mostra com showHidden=true', async () => {
    const createdRes = await client.callTool({
      name: 'create_habit',
      arguments: {
        title: 'Segredo pessoal',
        icon: 'heart',
        hideTitle: true,
        period: 'morning'
      }
    });
    const created = parseTextJson(createdRes);
    const habitId = (created.habit as { id: string; title: string }).id;
    expect((created.habit as { title: string }).title).toBe(HIDDEN_LABEL);

    const listRes = parseTextJson(await client.callTool({ name: 'list_habits', arguments: {} }));
    expect((listRes.habits as Array<{ title: string }>)[0].title).toBe(HIDDEN_LABEL);

    const todayRes = parseTextJson(await client.callTool({ name: 'get_today', arguments: {} }));
    const firstHabit = (todayRes.periods as Array<{ habits: Array<{ title: string }> }>)[0].habits[0];
    expect(firstHabit.title).toBe(HIDDEN_LABEL);

    // Continua manipulável por id
    const checkRes = parseTextJson(
      await client.callTool({ name: 'check_in_habit', arguments: { habitId } })
    );
    expect(checkRes.done).toBe(true);
    expect(checkRes.title).toBe(HIDDEN_LABEL);

    // Com showHidden=true exibe o título real
    const visibleConn = await connect(true);
    try {
      const visibleList = parseTextJson(
        await visibleConn.client.callTool({ name: 'list_habits', arguments: {} })
      );
      expect((visibleList.habits as Array<{ title: string }>)[0].title).toBe('Segredo pessoal');
    } finally {
      await visibleConn.close();
    }
  });

  it('cria hábito com meta de quantidade e sincroniza check-in ao cruzar meta', async () => {
    const created = parseTextJson(
      await client.callTool({
        name: 'create_habit',
        arguments: {
          title: 'Beber água',
          icon: 'droplets',
          period: 'morning',
          amountGoal: { type: 'count', target: 4, unit: 'copos', step: 2 }
        }
      })
    );
    const habitId = (created.habit as { id: string }).id;

    const add1 = parseTextJson(
      await client.callTool({ name: 'add_habit_progress', arguments: { habitId, date: '2026-12-20' } })
    );
    expect(add1.value).toBe(2);
    expect(add1.done).toBe(false);

    const add2 = parseTextJson(
      await client.callTool({ name: 'add_habit_progress', arguments: { habitId, date: '2026-12-20' } })
    );
    expect(add2.value).toBe(4);
    expect(add2.done).toBe(true);
    expect(await store.getLog('2026-12-20')).toContain(habitId);

    const setLow = parseTextJson(
      await client.callTool({
        name: 'set_habit_progress',
        arguments: { habitId, value: 1, date: '2026-12-20' }
      })
    );
    expect(setLow.value).toBe(1);
    expect(setLow.done).toBe(false);
    expect(await store.getLog('2026-12-20')).not.toContain(habitId);
  });

  it('gerencia hábitos "Evitar" com log_slip e undo_slip', async () => {
    const created = parseTextJson(
      await client.callTool({
        name: 'create_habit',
        arguments: {
          title: 'Sem refrigerante',
          icon: 'zap',
          kind: 'avoid',
          today: '2026-12-18'
        }
      })
    );
    const habitId = (created.habit as { id: string }).id;

    const wrongAction = await client.callTool({
      name: 'check_in_habit',
      arguments: { habitId, date: '2026-12-20' }
    });
    expect(wrongAction.isError).toBe(true);

    const slip = parseTextJson(
      await client.callTool({
        name: 'log_slip',
        arguments: { habitId, date: '2026-12-20', today: '2026-12-20' }
      })
    );
    expect(slip.slipped).toBe(true);
    expect(await store.getDayList('slips', '2026-12-20')).toContain(habitId);

    const undo = parseTextJson(
      await client.callTool({
        name: 'undo_slip',
        arguments: { habitId, date: '2026-12-20' }
      })
    );
    expect(undo.slipped).toBe(false);
    expect(await store.getDayList('slips', '2026-12-20')).toEqual([]);
  });

  it('cria, atualiza, conclui, reabre, replaneja e exclui (tombstone) tarefas', async () => {
    const created = parseTextJson(
      await client.callTool({
        name: 'create_task',
        arguments: {
          quick_text: 'ligar para o banco amanhã 19h 3p',
          today: '2026-12-20'
        }
      })
    );
    const task = created.task as {
      id: string;
      title: string;
      dueDate: string;
      dueTime: string;
      estimatedPomos: number;
      updatedAt: number;
    };
    expect(task.title).toBe('ligar para o banco');
    expect(task.dueDate).toBe('2026-12-21');
    expect(task.dueTime).toBe('19:00');
    expect(task.estimatedPomos).toBe(3);

    const updated = parseTextJson(
      await client.callTool({
        name: 'update_task',
        arguments: {
          taskId: task.id,
          dueDate: '2026-12-19',
          dueTime: '14:00',
          notes: 'Levar CPF'
        }
      })
    );
    expect((updated.task as { notes: string }).notes).toBe('Levar CPF');

    // Replan move a atrasada para hoje e remove dueTime
    const replan = parseTextJson(
      await client.callTool({
        name: 'replan_tasks',
        arguments: { destination: 'today', today: '2026-12-20' }
      })
    );
    expect(replan.movedCount).toBe(1);
    const afterReplan = await store.getTask(task.id);
    expect(afterReplan?.dueDate).toBe('2026-12-20');
    expect(afterReplan?.dueTime).toBeUndefined();

    const completed = parseTextJson(
      await client.callTool({ name: 'complete_task', arguments: { taskId: task.id } })
    );
    expect((completed.task as { done: boolean; doneAt?: number }).done).toBe(true);
    expect((completed.task as { doneAt?: number }).doneAt).toBeTypeOf('number');

    const reopened = parseTextJson(
      await client.callTool({ name: 'reopen_task', arguments: { taskId: task.id } })
    );
    expect((reopened.task as { done: boolean }).done).toBe(false);

    const deleted = parseTextJson(
      await client.callTool({ name: 'delete_task', arguments: { taskId: task.id } })
    );
    expect(deleted.deleted).toBe(true);
    const storedAfterDelete = await store.getTask(task.id);
    expect(storedAfterDelete?.deleted).toBe(true);

    const listPending = parseTextJson(await client.callTool({ name: 'list_tasks', arguments: {} }));
    expect(listPending.count).toBe(0);
  });

  it('retorna estatísticas, Monólito e resumo de sessões Pomo', async () => {
    const h = parseTextJson(
      await client.callTool({
        name: 'create_habit',
        arguments: { title: 'Meditar', icon: 'brain', today: '2026-12-18' }
      })
    );
    const habitId = (h.habit as { id: string }).id;
    await client.callTool({ name: 'check_in_habit', arguments: { habitId, date: '2026-12-19' } });
    await client.callTool({ name: 'check_in_habit', arguments: { habitId, date: '2026-12-20' } });

    store.pomoSessions.push({
      id: 'p1',
      kind: 'focus',
      startedAt: new Date(2026, 11, 20, 9, 0, 0).getTime(),
      endedAt: new Date(2026, 11, 20, 9, 25, 0).getTime(),
      plannedSeconds: 1500,
      actualSeconds: 1500,
      completed: true,
      habitId
    });
    store.pomoSessions.push({
      id: 'p2',
      kind: 'focus',
      startedAt: new Date(2026, 11, 20, 10, 0, 0).getTime(),
      endedAt: new Date(2026, 11, 20, 10, 10, 0).getTime(),
      plannedSeconds: 1500,
      actualSeconds: 600,
      completed: false
    });

    const stats = parseTextJson(
      await client.callTool({ name: 'get_stats', arguments: { range: 7, today: '2026-12-20' } })
    );
    expect(stats.rangeDays).toBe(7);
    expect(stats.currentBestStreakDays).toBe(2);
    expect((stats.monolith as { totalCompletions: number }).totalCompletions).toBe(2);

    const pomo = parseTextJson(
      await client.callTool({
        name: 'list_pomo_sessions',
        arguments: { from: '2026-12-20', to: '2026-12-20', today: '2026-12-20' }
      })
    );
    expect((pomo.summary as { focusSessions: number }).focusSessions).toBe(1);
    expect((pomo.summary as { focusSeconds: number }).focusSeconds).toBe(2100);
    expect((pomo.summary as { interrupted: number }).interrupted).toBe(1);
  });
});
