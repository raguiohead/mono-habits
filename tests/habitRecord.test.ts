import { describe, it, expect } from 'vitest';
import { HABIT_ICON_KEYS, HABIT_ICON_LIST, isValidHabitIcon } from '@/lib/habitIcons';
import { buildHabitRecord } from '@/lib/habitRecord';
import { applyTaskUpdate, createPomoTask, markTaskDeleted, setTaskDone } from '@/lib/tasks';

describe('habitIcons', () => {
  it('expõe chaves únicas e valida corretamente', () => {
    expect(new Set(HABIT_ICON_KEYS).size).toBe(HABIT_ICON_KEYS.length);
    expect(HABIT_ICON_LIST.map((i) => i.key)).toEqual([...HABIT_ICON_KEYS]);
    expect(isValidHabitIcon('droplets')).toBe(true);
    expect(isValidHabitIcon('invalid-icon')).toBe(false);
    expect(isValidHabitIcon(null)).toBe(false);
  });
});

describe('buildHabitRecord', () => {
  const now = new Date('2026-12-20T12:00:00');

  it('normaliza hábito de construção padrão sem campos undefined', () => {
    const habit = buildHabitRecord(
      {
        title: '  Ler livro  ',
        category: '  ',
        icon: 'book',
        frequency: [5, 1, 3],
        description: '   Ler   20 páginas   ',
        period: 'morning',
        reminderTime: '08:30',
        amountGoal: { type: 'minutes', target: 20, step: 5 }
      },
      undefined,
      now
    );

    expect(habit.id).toMatch(/^habit-/);
    expect(habit.title).toBe('Ler livro');
    expect(habit.category).toBe('Geral');
    expect(habit.icon).toBe('book');
    expect(habit.frequency).toEqual([1, 3, 5]);
    expect(habit.description).toBe('Ler 20 páginas');
    expect(habit.period).toBe('morning');
    expect(habit.reminderTime).toBe('08:30');
    expect(habit.amountGoal).toEqual({ type: 'minutes', target: 20, step: 5 });
    expect(habit.kind).toBeUndefined();
    expect(habit.hideTitle).toBe(false);
    expect(habit.archived).toBe(false);
    expect(habit.createdAt).toBe(now.getTime());
    expect(Object.values(habit).every((v) => v !== undefined)).toBe(true);
  });

  it('remove metas, lembrete e meta semanal em hábitos a evitar', () => {
    const habit = buildHabitRecord(
      {
        title: 'Sem açúcar',
        category: 'Saúde',
        icon: 'zap',
        kind: 'avoid',
        frequency: [0, 1, 2, 3, 4, 5, 6],
        pomoGoal: { type: 'sessions', target: 2 },
        amountGoal: { type: 'count', target: 3 },
        reminderTime: '10:00',
        weeklyTarget: 5
      },
      undefined,
      now
    );

    expect(habit.kind).toBe('avoid');
    expect('pomoGoal' in habit).toBe(false);
    expect('amountGoal' in habit).toBe(false);
    expect('reminderTime' in habit).toBe(false);
    expect('weeklyTarget' in habit).toBe(false);
  });

  it('dá prioridade a pomoGoal quando pomoGoal e amountGoal são enviados juntos', () => {
    const habit = buildHabitRecord(
      {
        title: 'Estudar',
        category: 'Foco',
        icon: 'brain',
        frequency: [1, 2, 3, 4, 5],
        pomoGoal: { type: 'sessions', target: 2 },
        amountGoal: { type: 'minutes', target: 30 }
      },
      undefined,
      now
    );

    expect(habit.pomoGoal).toEqual({ type: 'sessions', target: 2 });
    expect('amountGoal' in habit).toBe(false);
  });
});

describe('helpers puros de tarefa', () => {
  it('applyTaskUpdate preserva google/order/createdAt, limpa dueTime se dueDate sair e atualiza updatedAt', () => {
    const base = {
      ...createPomoTask({
        title: 'Original',
        estimatedPomos: 2,
        notes: 'Nota inicial',
        dueDate: '2026-12-20',
        dueTime: '19:00',
        order: 3
      }),
      google: { listId: 'l1', taskId: 'g1', updated: '2026-12-20T10:00:00Z' }
    };

    const updated = applyTaskUpdate(
      base,
      { title: '  Atualizada  ', dueDate: undefined, estimatedPomos: 20 },
      base.createdAt + 5000
    );

    expect(updated.title).toBe('Atualizada');
    expect(updated.estimatedPomos).toBe(12);
    expect(updated.dueDate).toBeUndefined();
    expect(updated.dueTime).toBeUndefined();
    expect(updated.notes).toBe('Nota inicial');
    expect(updated.google).toEqual(base.google);
    expect(updated.order).toBe(3);
    expect(updated.createdAt).toBe(base.createdAt);
    expect(updated.updatedAt).toBe(base.createdAt + 5000);
  });

  it('setTaskDone define e limpa doneAt corretamente', () => {
    const base = createPomoTask({ title: 'T1' });
    const done = setTaskDone(base, true, base.createdAt + 1000);
    expect(done.done).toBe(true);
    expect(done.doneAt).toBe(base.createdAt + 1000);
    expect(done.updatedAt).toBe(base.createdAt + 1000);

    const reopened = setTaskDone(done, false, base.createdAt + 2000);
    expect(reopened.done).toBe(false);
    expect(reopened.doneAt).toBeUndefined();
    expect(reopened.updatedAt).toBe(base.createdAt + 2000);
  });

  it('markTaskDeleted cria tombstone preservando campos para sync', () => {
    const base = createPomoTask({ title: 'Excluir me', dueDate: '2026-12-20' });
    const tomb = markTaskDeleted(base, base.createdAt + 3000);
    expect(tomb.deleted).toBe(true);
    expect(tomb.title).toBe('Excluir me');
    expect(tomb.dueDate).toBe('2026-12-20');
    expect(tomb.updatedAt).toBe(base.createdAt + 3000);
  });
});
