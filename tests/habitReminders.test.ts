import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockCheckPermissions = vi.fn();
const mockCreateChannel = vi.fn();
const mockRegisterActionTypes = vi.fn();
const mockSchedule = vi.fn();
const mockCancel = vi.fn();
const mockCheckExactNotificationSetting = vi.fn();

vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: (...args: unknown[]) => mockCheckPermissions(...args),
    createChannel: (...args: unknown[]) => mockCreateChannel(...args),
    registerActionTypes: (...args: unknown[]) => mockRegisterActionTypes(...args),
    schedule: (...args: unknown[]) => mockSchedule(...args),
    cancel: (...args: unknown[]) => mockCancel(...args),
    checkExactNotificationSetting: (...args: unknown[]) => mockCheckExactNotificationSetting(...args)
  }
}));

import { Capacitor } from '@capacitor/core';
import {
  HABIT_REMINDER_BASE_ID,
  HABIT_REMINDER_MAX_HABITS,
  HABIT_REMINDER_TITLE,
  buildHabitReminderPlan,
  defaultReminderTimeForPeriod,
  getDueWebHabitReminders,
  normalizeReminderTime,
  withSanitizedReminderTime
} from '@/lib/habitReminders';
import {
  HABIT_REMINDER_ACTION_TYPE_ID,
  HABIT_REMINDER_COMPLETE_ACTION_ID,
  cancelNativeHabitReminders,
  scheduleNativeHabitReminders
} from '@/lib/notifications';
import { isDiscreetNow } from '@/lib/discreet';
import { type Habit } from '@/types/habit';

const mkHabit = (id: string, extra: Partial<Habit> = {}): Habit => ({
  id,
  title: `Hábito ${id}`,
  category: 'Geral',
  icon: 'target',
  frequency: [0, 1, 2, 3, 4, 5, 6],
  createdAt: new Date(2026, 0, 1).getTime(),
  ...extra
});

describe('normalizeReminderTime e withSanitizedReminderTime', () => {
  it('mantém horários HH:MM válidos e descarta valores inválidos', () => {
    expect(normalizeReminderTime('00:00')).toBe('00:00');
    expect(normalizeReminderTime('18:00')).toBe('18:00');
    expect(normalizeReminderTime('23:59')).toBe('23:59');
    expect(normalizeReminderTime('25:00')).toBeUndefined();
    expect(normalizeReminderTime('8:00')).toBeUndefined();
    expect(normalizeReminderTime(1800)).toBeUndefined();
    expect(normalizeReminderTime(null)).toBeUndefined();
  });

  it('remove reminderTime inválido do objeto de hábito sem deixar chave undefined', () => {
    const valid = withSanitizedReminderTime(mkHabit('h1', { reminderTime: '18:00' }));
    expect(valid.reminderTime).toBe('18:00');

    const invalid = withSanitizedReminderTime({ ...mkHabit('h2'), reminderTime: '25:00' });
    expect('reminderTime' in invalid).toBe(false);
    expect(invalid.reminderTime).toBeUndefined();

    const absent = withSanitizedReminderTime(mkHabit('h3'));
    expect('reminderTime' in absent).toBe(false);
  });
});

describe('defaultReminderTimeForPeriod', () => {
  it('sugere o horário padrão por período do dia', () => {
    expect(defaultReminderTimeForPeriod('morning')).toBe('08:00');
    expect(defaultReminderTimeForPeriod('afternoon')).toBe('14:00');
    expect(defaultReminderTimeForPeriod('evening')).toBe('20:00');
    expect(defaultReminderTimeForPeriod('any')).toBe('20:00');
    expect(defaultReminderTimeForPeriod(undefined)).toBe('20:00');
  });
});

describe('buildHabitReminderPlan', () => {
  // 2026-10-15 é quinta-feira (day = 4)
  const thursdayMorning = new Date(2026, 9, 15, 10, 0, 0, 0);

  it('agenda hábito diário com horário futuro hoje e nos próximos dias', () => {
    const h = mkHabit('treino', { title: 'Treino', reminderTime: '18:00' });
    const plan = buildHabitReminderPlan({
      now: thursdayMorning,
      habits: [h],
      logs: {},
      isDiscreetAt: () => false,
      days: 3
    });

    expect(plan).toHaveLength(3);
    expect(plan.map((item) => ({ id: item.id, dateKey: item.dateKey, title: item.title, body: item.body }))).toEqual([
      { id: 3000, dateKey: '2026-10-15', title: HABIT_REMINDER_TITLE, body: 'Treino · 18:00' },
      { id: 3100, dateKey: '2026-10-16', title: HABIT_REMINDER_TITLE, body: 'Treino · 18:00' },
      { id: 3200, dateKey: '2026-10-17', title: HABIT_REMINDER_TITLE, body: 'Treino · 18:00' }
    ]);
    expect(plan[0].at).toEqual(new Date(2026, 9, 15, 18, 0, 0, 0));
  });

  it('pula hoje se o horário já passou ou se o hábito já foi concluído hoje', () => {
    const pastToday = mkHabit('h1', { title: 'Meditar', reminderTime: '09:00', createdAt: 100 });
    const doneToday = mkHabit('h2', { title: 'Ler', reminderTime: '18:00', createdAt: 200 });

    const plan = buildHabitReminderPlan({
      now: thursdayMorning,
      habits: [pastToday, doneToday],
      logs: { '2026-10-15': ['h2'] },
      isDiscreetAt: () => false,
      days: 2
    });

    expect(plan.map((i) => ({ id: i.id, habitId: i.habitId, dateKey: i.dateKey }))).toEqual([
      { id: 3100, habitId: 'h1', dateKey: '2026-10-16' },
      { id: 3101, habitId: 'h2', dateKey: '2026-10-16' }
    ]);
  });

  it('pula hábito semanal nos dias restantes da semana quando a meta semanal já foi cumprida e agenda na próxima semana', () => {
    // 2026-10-15 é quinta-feira; semana atual = 2026-10-12 (seg) a 2026-10-18 (dom)
    // Próxima semana começa em 2026-10-19 (seg, dayOffset = 4)
    const weekly = mkHabit('corrida', {
      title: 'Correr',
      reminderTime: '18:00',
      weeklyTarget: 2,
      weeklyTargetFrom: '2026-10-12'
    });

    const plan = buildHabitReminderPlan({
      now: thursdayMorning,
      habits: [weekly],
      logs: {
        '2026-10-12': ['corrida'],
        '2026-10-13': ['corrida']
      },
      isDiscreetAt: () => false,
      days: 6
    });

    // Quinta (15), sexta (16), sábado (17) e domingo (18) são pulados; segunda (19) e terça (20) entram
    expect(plan.map((i) => i.dateKey)).toEqual(['2026-10-19', '2026-10-20']);
    expect(plan.map((i) => i.id)).toEqual([3400, 3500]);
  });

  it('ignora hábitos de evitação (avoid), arquivados e sem reminderTime válido', () => {
    const habits: Habit[] = [
      mkHabit('avoid1', { kind: 'avoid', reminderTime: '18:00' }),
      mkHabit('arch1', { archived: true, reminderTime: '18:00' }),
      mkHabit('no-rem', {}),
      mkHabit('bad-rem', { reminderTime: '25:00' }),
      mkHabit('ok', { title: 'Água', reminderTime: '18:00' })
    ];

    const plan = buildHabitReminderPlan({
      now: thursdayMorning,
      habits,
      logs: {},
      isDiscreetAt: () => false,
      days: 1
    });

    expect(plan).toHaveLength(1);
    expect(plan[0].habitId).toBe('ok');
    expect(plan[0].id).toBe(3000);
  });

  it('usa corpo genérico para hábito com hideTitle ou horário dentro da janela do Modo Discreto', () => {
    const hiddenHabit = mkHabit('h1', { title: 'Terapia', hideTitle: true, reminderTime: '14:00', createdAt: 100 });
    const nightHabit = mkHabit('h2', { title: 'Diário', reminderTime: '22:30', createdAt: 200 });
    const dayHabit = mkHabit('h3', { title: 'Caminhada', reminderTime: '15:00', createdAt: 300 });

    const discreetSettings = {
      discreetMode: 'auto' as const,
      discreetFrom: '22:00',
      discreetTo: '07:00'
    };

    const plan = buildHabitReminderPlan({
      now: thursdayMorning,
      habits: [hiddenHabit, nightHabit, dayHabit],
      logs: {},
      isDiscreetAt: (at) => isDiscreetNow(discreetSettings, at),
      days: 1
    });

    expect(plan.map((i) => ({ habitId: i.habitId, body: i.body }))).toEqual([
      { habitId: 'h1', body: 'Hora de um hábito · 14:00' },
      { habitId: 'h2', body: 'Hora de um hábito · 22:30' },
      { habitId: 'h3', body: 'Caminhada · 15:00' }
    ]);
  });

  it('gera IDs estáveis na faixa 3000–3999 ordenados por createdAt, independentemente da ordem de entrada', () => {
    const newer = mkHabit('h-new', { reminderTime: '18:00', createdAt: 2000 });
    const older = mkHabit('h-old', { reminderTime: '18:00', createdAt: 1000 });

    const planA = buildHabitReminderPlan({
      now: thursdayMorning,
      habits: [newer, older],
      logs: {},
      isDiscreetAt: () => false,
      days: 2
    });
    const planB = buildHabitReminderPlan({
      now: thursdayMorning,
      habits: [older, newer],
      logs: {},
      isDiscreetAt: () => false,
      days: 2
    });

    expect(planA.map((i) => [i.habitId, i.id])).toEqual([
      ['h-old', 3000],
      ['h-new', 3001],
      ['h-old', 3100],
      ['h-new', 3101]
    ]);
    expect(planB.map((i) => [i.habitId, i.id])).toEqual(planA.map((i) => [i.habitId, i.id]));
  });

  it('limita a 100 hábitos com lembrete e registra aviso quando excede o limite', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const habits = Array.from({ length: HABIT_REMINDER_MAX_HABITS + 5 }, (_, idx) =>
      mkHabit(`h-${idx}`, { reminderTime: '18:00', createdAt: 1000 + idx })
    );

    const plan = buildHabitReminderPlan({
      now: thursdayMorning,
      habits,
      logs: {},
      isDiscreetAt: () => false,
      days: 7
    });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(plan).toHaveLength(HABIT_REMINDER_MAX_HABITS * 7);
    expect(Math.min(...plan.map((i) => i.id))).toBe(HABIT_REMINDER_BASE_ID);
    expect(Math.max(...plan.map((i) => i.id))).toBe(3699);
    warnSpy.mockRestore();
  });
});

describe('getDueWebHabitReminders', () => {
  it('retorna lembretes devidos dentro da janela de tolerância e evita repetição no mesmo dia e horário', () => {
    const habit = mkHabit('treino', { title: 'Treino', reminderTime: '18:00' });

    // Antes do horário: não dispara
    expect(
      getDueWebHabitReminders({
        now: new Date(2026, 9, 15, 17, 59),
        habits: [habit],
        logs: {},
        isDiscreetAt: () => false,
        sentMap: {}
      })
    ).toEqual([]);

    // No horário exato: dispara
    const due = getDueWebHabitReminders({
      now: new Date(2026, 9, 15, 18, 0),
      habits: [habit],
      logs: {},
      isDiscreetAt: () => false,
      sentMap: {}
    });
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({
      dateKey: '2026-10-15',
      time: '18:00',
      sentToken: '2026-10-15|18:00',
      title: HABIT_REMINDER_TITLE,
      body: 'Treino · 18:00'
    });

    // Já enviado no mesmo dia e horário: não repete
    expect(
      getDueWebHabitReminders({
        now: new Date(2026, 9, 15, 18, 5),
        habits: [habit],
        logs: {},
        isDiscreetAt: () => false,
        sentMap: { treino: '2026-10-15|18:00' }
      })
    ).toEqual([]);

    // Horário muito passado (fora da janela): não dispara
    expect(
      getDueWebHabitReminders({
        now: new Date(2026, 9, 15, 19, 30),
        habits: [habit],
        logs: {},
        isDiscreetAt: () => false,
        sentMap: {}
      })
    ).toEqual([]);
  });

  it('oculta título na web quando hideTitle ou modo discreto está ativo', () => {
    const habit = mkHabit('h1', { title: 'Segredo', hideTitle: true, reminderTime: '18:00' });
    const due = getDueWebHabitReminders({
      now: new Date(2026, 9, 15, 18, 2),
      habits: [habit],
      logs: {},
      isDiscreetAt: () => false,
      sentMap: {}
    });
    expect(due[0]?.body).toBe('Hora de um hábito · 18:00');
  });
});

describe('scheduleNativeHabitReminders e cancelNativeHabitReminders', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() {
        return store.size;
      }
    };
    vi.restoreAllMocks();
    mockCheckPermissions.mockReset().mockResolvedValue({ display: 'granted' });
    mockCreateChannel.mockReset().mockResolvedValue(undefined);
    mockRegisterActionTypes.mockReset().mockResolvedValue(undefined);
    mockSchedule.mockReset().mockResolvedValue({ notifications: [] });
    mockCancel.mockReset().mockResolvedValue(undefined);
    mockCheckExactNotificationSetting.mockReset().mockResolvedValue({ exact_alarm: 'denied' });
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  });

  it('agenda com ação HABIT_REMINDER, guarda IDs em mono_habits_habit_reminders_v1 e cancela apenas os seus IDs', async () => {
    const items = [
      {
        id: 3000,
        habitId: 'h1',
        dateKey: '2026-10-15',
        at: new Date(2026, 9, 15, 18, 0),
        title: HABIT_REMINDER_TITLE,
        body: 'Treino · 18:00'
      },
      {
        id: 3100,
        habitId: 'h1',
        dateKey: '2026-10-16',
        at: new Date(2026, 9, 16, 18, 0),
        title: HABIT_REMINDER_TITLE,
        body: 'Treino · 18:00'
      }
    ];

    const ok = await scheduleNativeHabitReminders(items);
    expect(ok).toBe(true);
    expect(mockRegisterActionTypes).toHaveBeenCalledWith({
      types: [
        {
          id: HABIT_REMINDER_ACTION_TYPE_ID,
          actions: [{ id: HABIT_REMINDER_COMPLETE_ACTION_ID, title: 'Marcar como feito' }]
        }
      ]
    });
    expect(mockSchedule).toHaveBeenCalledWith({
      notifications: [
        expect.objectContaining({
          id: 3000,
          title: HABIT_REMINDER_TITLE,
          body: 'Treino · 18:00',
          channelId: 'mono-habits',
          actionTypeId: HABIT_REMINDER_ACTION_TYPE_ID,
          autoCancel: true,
          extra: { habitId: 'h1', dateKey: '2026-10-15' },
          schedule: { at: items[0].at, allowWhileIdle: true },
          isExactNotification: false
        }),
        expect.objectContaining({
          id: 3100,
          extra: { habitId: 'h1', dateKey: '2026-10-16' }
        })
      ]
    });
    expect(store.get('mono_habits_habit_reminders_v1')).toBe('[3000,3100]');

    await cancelNativeHabitReminders();
    expect(mockCancel).toHaveBeenCalledWith({
      notifications: [{ id: 3000 }, { id: 3100 }]
    });
    expect(store.has('mono_habits_habit_reminders_v1')).toBe(false);
  });
});
