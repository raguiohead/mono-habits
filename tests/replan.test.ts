import { describe, expect, it } from 'vitest';
import {
  REPLAN_EVENING_HOUR,
  applyTaskMoves,
  buildReplanPlan,
  defaultReplanDestinations,
  formatReplanNoticeText,
  hasReplanItems
} from '@/lib/replan';
import { type Habit, type PomoTask } from '@/types/habit';

const makeHabit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'h1',
  title: 'Ler 20 páginas',
  category: 'Intelecto',
  icon: 'book',
  frequency: [0, 1, 2, 3, 4, 5, 6],
  archived: false,
  createdAt: new Date(2026, 11, 1, 8, 0).getTime(),
  ...overrides
});

const makeTask = (overrides: Partial<PomoTask> = {}): PomoTask => ({
  id: 't1',
  title: 'Revisar contrato',
  estimatedPomos: 2,
  done: false,
  createdAt: new Date(2026, 11, 10, 9, 0).getTime(),
  updatedAt: new Date(2026, 11, 10, 9, 0).getTime(),
  order: 0,
  ...overrides
});

describe('buildReplanPlan', () => {
  // Terça, 15 de dezembro de 2026 (ontem = segunda, 2026-12-14, getDay() = 1)
  const morning = new Date(2026, 11, 15, 9, 30);
  const beforeCutoff = new Date(2026, 11, 15, 19, 59);
  const atCutoff = new Date(2026, 11, 15, REPLAN_EVENING_HOUR, 0);
  const lateEvening = new Date(2026, 11, 15, 22, 15);

  it('inclui tarefas atrasadas ativas e ignora concluídas, deletadas, futuras e sem data', () => {
    const tasks: PomoTask[] = [
      makeTask({ id: 'overdue-old', title: 'Antiga', dueDate: '2026-12-12', order: 2 }),
      makeTask({ id: 'overdue-yest', title: 'Ontem', dueDate: '2026-12-14', dueTime: '18:00', order: 1 }),
      makeTask({ id: 'done-yest', title: 'Feita', dueDate: '2026-12-14', done: true }),
      makeTask({ id: 'deleted-yest', title: 'Excluída', dueDate: '2026-12-14', deleted: true }),
      makeTask({ id: 'today', title: 'Hoje', dueDate: '2026-12-15' }),
      makeTask({ id: 'tomorrow', title: 'Amanhã', dueDate: '2026-12-16' }),
      makeTask({ id: 'no-date', title: 'Sem data' })
    ];

    const plan = buildReplanPlan({
      now: morning,
      tasks,
      habits: [],
      logs: {},
      graces: {},
      slips: {},
      gracesPerMonth: 1
    });

    expect(plan.overdueTasks.map((t) => t.id)).toEqual(['overdue-old', 'overdue-yest']);
    expect(plan.todayOpenTasks).toEqual([]);
    expect(plan.graceCandidates).toEqual([]);
    expect(hasReplanItems(plan)).toBe(true);
  });

  it('respeita o horário de corte das 20:00 para tarefas de hoje ainda abertas', () => {
    const tasks: PomoTask[] = [
      makeTask({ id: 'today-open', title: 'Fechar relatório', dueDate: '2026-12-15', dueTime: '21:00' }),
      makeTask({ id: 'today-done', title: 'Já feita', dueDate: '2026-12-15', done: true }),
      makeTask({ id: 'today-deleted', title: 'Deletada', dueDate: '2026-12-15', deleted: true })
    ];

    const planBefore = buildReplanPlan({
      now: beforeCutoff,
      tasks,
      habits: [],
      logs: {},
      graces: {},
      slips: {},
      gracesPerMonth: 1
    });
    expect(planBefore.todayOpenTasks).toEqual([]);
    expect(hasReplanItems(planBefore)).toBe(false);

    const planAt = buildReplanPlan({
      now: atCutoff,
      tasks,
      habits: [],
      logs: {},
      graces: {},
      slips: {},
      gracesPerMonth: 1
    });
    expect(planAt.todayOpenTasks.map((t) => t.id)).toEqual(['today-open']);
    expect(hasReplanItems(planAt)).toBe(true);

    const planLate = buildReplanPlan({
      now: lateEvening,
      tasks,
      habits: [],
      logs: {},
      graces: {},
      slips: {},
      gracesPerMonth: 1
    });
    expect(planLate.todayOpenTasks.map((t) => t.id)).toEqual(['today-open']);
  });

  it('seleciona candidatos de graça de ontem respeitando conclusão, graça prévia, cota e agendamento', () => {
    const habits: Habit[] = [
      makeHabit({ id: 'eligible', title: 'Treino', frequency: [1, 3, 5] }), // seg = ontem
      makeHabit({ id: 'completed', title: 'Leitura', frequency: [1] }),
      makeHabit({ id: 'graced', title: 'Meditar', frequency: [1] }),
      makeHabit({ id: 'no-quota', title: 'Correr', frequency: [1] }),
      makeHabit({ id: 'not-scheduled', title: 'Natação', frequency: [2, 4] }), // só ter/qui
      makeHabit({ id: 'archived', title: 'Arquivado', archived: true, frequency: [1] }),
      makeHabit({
        id: 'created-today',
        title: 'Novo hoje',
        frequency: [1],
        createdAt: new Date(2026, 11, 15, 7, 0).getTime()
      })
    ];

    const plan = buildReplanPlan({
      now: morning,
      tasks: [],
      habits,
      logs: { '2026-12-14': ['completed'] },
      graces: {
        '2026-12-14': ['graced'],
        '2026-12-05': ['no-quota'] // já consumiu a única graça do mês
      },
      slips: {},
      gracesPerMonth: 1
    });

    expect(plan.graceCandidates).toEqual([{ habitId: 'eligible', dateKey: '2026-12-14' }]);
  });

  it('não sugere candidatos de graça quando a cota mensal é 0 (dias de graça desativados)', () => {
    const plan = buildReplanPlan({
      now: morning,
      tasks: [],
      habits: [makeHabit({ id: 'h1' })],
      logs: {},
      graces: {},
      slips: {},
      gracesPerMonth: 0
    });

    expect(plan.graceCandidates).toEqual([]);
    expect(hasReplanItems(plan)).toBe(false);
  });

  it('exclui hábitos semanais e hábitos de evitação dos candidatos de graça', () => {
    const habits: Habit[] = [
      makeHabit({ id: 'daily', title: 'Diário', frequency: [0, 1, 2, 3, 4, 5, 6] }),
      makeHabit({
        id: 'weekly',
        title: 'Academia 3x',
        weeklyTarget: 3,
        weeklyTargetFrom: '2026-12-07',
        frequency: [0, 1, 2, 3, 4, 5, 6]
      }),
      makeHabit({
        id: 'avoid',
        title: 'Sem açúcar',
        kind: 'avoid',
        frequency: [0, 1, 2, 3, 4, 5, 6]
      })
    ];

    const plan = buildReplanPlan({
      now: morning,
      tasks: [],
      habits,
      logs: {},
      graces: {},
      slips: { '2026-12-14': ['avoid'] },
      gracesPerMonth: 2
    });

    expect(plan.graceCandidates).toEqual([{ habitId: 'daily', dateKey: '2026-12-14' }]);
  });

  it('respeita a cota mensal de 2 graças por hábito', () => {
    const habit = makeHabit({ id: 'h1' });

    const withOneUsed = buildReplanPlan({
      now: morning,
      tasks: [],
      habits: [habit],
      logs: {},
      graces: { '2026-12-02': ['h1'] },
      gracesPerMonth: 2
    });
    expect(withOneUsed.graceCandidates).toEqual([{ habitId: 'h1', dateKey: '2026-12-14' }]);

    const withTwoUsed = buildReplanPlan({
      now: morning,
      tasks: [],
      habits: [habit],
      logs: {},
      graces: { '2026-12-02': ['h1'], '2026-12-08': ['h1'] },
      gracesPerMonth: 2
    });
    expect(withTwoUsed.graceCandidates).toEqual([]);
  });
});

describe('defaultReplanDestinations', () => {
  it('pré-seleciona Hoje para atrasadas e Amanhã para tarefas abertas de hoje à noite', () => {
    const overdue = makeTask({ id: 't-old', dueDate: '2026-12-14' });
    const evening = makeTask({ id: 't-today', dueDate: '2026-12-15' });
    expect(
      defaultReplanDestinations({ overdueTasks: [overdue], todayOpenTasks: [evening], graceCandidates: [] })
    ).toEqual({
      't-old': 'today',
      't-today': 'tomorrow'
    });
  });
});

describe('applyTaskMoves', () => {
  const now = new Date(2026, 11, 15, 10, 0);

  it('move tarefas para today, tomorrow e none, apagando dueTime quando o dia muda e atualizando updatedAt', () => {
    const tToday = makeTask({ id: 't1', dueDate: '2026-12-14', dueTime: '09:00', updatedAt: 100 });
    const tTomorrow = makeTask({ id: 't2', dueDate: '2026-12-14', dueTime: '18:30', updatedAt: 100 });
    const tNone = makeTask({ id: 't3', dueDate: '2026-12-13', dueTime: '14:00', updatedAt: 100 });
    const untouched = makeTask({ id: 't4', dueDate: '2026-12-20', dueTime: '11:00', updatedAt: 100 });

    const result = applyTaskMoves(
      [tToday, tTomorrow, tNone, untouched],
      [
        { taskId: 't1', to: 'today' },
        { taskId: 't2', to: 'tomorrow' },
        { taskId: 't3', to: 'none' }
      ],
      now
    );

    expect(result[0].dueDate).toBe('2026-12-15');
    expect(result[0].dueTime).toBeUndefined();
    expect('dueTime' in result[0]).toBe(false);
    expect(result[0].updatedAt).toBe(now.getTime());

    expect(result[1].dueDate).toBe('2026-12-16');
    expect(result[1].dueTime).toBeUndefined();
    expect('dueTime' in result[1]).toBe(false);
    expect(result[1].updatedAt).toBe(now.getTime());

    expect(result[2].dueDate).toBeUndefined();
    expect('dueDate' in result[2]).toBe(false);
    expect('dueTime' in result[2]).toBe(false);
    expect(result[2].updatedAt).toBe(now.getTime());

    // Tarefa não incluída em moves fica idêntica
    expect(result[3]).toBe(untouched);
    // Input original não foi mutado
    expect(tToday.dueDate).toBe('2026-12-14');
    expect(tToday.dueTime).toBe('09:00');
  });

  it('mantém dueTime e updatedAt quando a tarefa já está no dia escolhido (ex.: tarefa de hoje mantida em hoje)', () => {
    const todayTask = makeTask({
      id: 't-today',
      dueDate: '2026-12-15',
      dueTime: '21:30',
      updatedAt: 500
    });

    const result = applyTaskMoves([todayTask], [{ taskId: 't-today', to: 'today' }], now);
    expect(result[0]).toBe(todayTask);
    expect(result[0].dueDate).toBe('2026-12-15');
    expect(result[0].dueTime).toBe('21:30');
    expect(result[0].updatedAt).toBe(500);
  });
});

describe('formatReplanNoticeText', () => {
  it('formata singular e plural para tarefas e hábitos de ontem', () => {
    const t = makeTask({ id: 't1', dueDate: '2026-12-14' });
    const g = { habitId: 'h1', dateKey: '2026-12-14' };

    expect(
      formatReplanNoticeText({ overdueTasks: [t, t, t], todayOpenTasks: [], graceCandidates: [g] })
    ).toBe('3 tarefas e 1 hábito ficaram de ontem');

    expect(
      formatReplanNoticeText({ overdueTasks: [t], todayOpenTasks: [], graceCandidates: [g, g] })
    ).toBe('1 tarefa e 2 hábitos ficaram de ontem');

    expect(
      formatReplanNoticeText({ overdueTasks: [t], todayOpenTasks: [], graceCandidates: [] })
    ).toBe('1 tarefa ficou de ontem');

    expect(
      formatReplanNoticeText({ overdueTasks: [t, t], todayOpenTasks: [], graceCandidates: [] })
    ).toBe('2 tarefas ficaram de ontem');

    expect(
      formatReplanNoticeText({ overdueTasks: [], todayOpenTasks: [], graceCandidates: [g] })
    ).toBe('1 hábito ficou de ontem');

    expect(
      formatReplanNoticeText({ overdueTasks: [], todayOpenTasks: [], graceCandidates: [g, g] })
    ).toBe('2 hábitos ficaram de ontem');
  });

  it('usa o texto noturno quando há apenas tarefas abertas de hoje após as 20:00', () => {
    const t = makeTask({ id: 't1', dueDate: '2026-12-15' });
    expect(
      formatReplanNoticeText({ overdueTasks: [], todayOpenTasks: [t], graceCandidates: [] })
    ).toBe('Ainda dá tempo, ou fica para amanhã?');
  });
});
