import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockCheckPermissions = vi.fn();
const mockCreateChannel = vi.fn();
const mockRegisterActionTypes = vi.fn();
const mockSchedule = vi.fn();
const mockCancel = vi.fn();
const mockCheckExactNotificationSetting = vi.fn();
const mockChangeExactNotificationSetting = vi.fn();

vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: (...args: unknown[]) => mockCheckPermissions(...args),
    createChannel: (...args: unknown[]) => mockCreateChannel(...args),
    registerActionTypes: (...args: unknown[]) => mockRegisterActionTypes(...args),
    schedule: (...args: unknown[]) => mockSchedule(...args),
    cancel: (...args: unknown[]) => mockCancel(...args),
    checkExactNotificationSetting: (...args: unknown[]) => mockCheckExactNotificationSetting(...args),
    changeExactNotificationSetting: (...args: unknown[]) => mockChangeExactNotificationSetting(...args)
  }
}));

import { Capacitor } from '@capacitor/core';
import {
  EXACT_ALARM_CHANGED_EVENT,
  NATIVE_REMINDER_BASE_ID,
  checkNativeExactAlarm,
  openNativeExactAlarmSetting,
  scheduleNativeHabitReminders,
  scheduleNativeReminders
} from '@/lib/notifications';
import { buildNativeReminderPlan } from '@/lib/settings';
import { HABIT_REMINDER_TITLE } from '@/lib/habitReminders';
import { type Habit } from '@/types/habit';

describe('alarmes exatos no Android (lembretes diários e por hábito)', () => {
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
    mockCheckExactNotificationSetting.mockReset().mockResolvedValue({ exact_alarm: 'granted' });
    mockChangeExactNotificationSetting.mockReset().mockResolvedValue({ exact_alarm: 'granted' });
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  });

  const dailyItems = [
    { offset: 0, at: new Date(2026, 9, 15, 20, 0), body: 'Falta 1 hábito para hoje.' },
    { offset: 1, at: new Date(2026, 9, 16, 20, 0), body: 'Falta 1 hábito para hoje.' }
  ];

  const habitItems = [
    {
      id: 3000,
      habitId: 'h1',
      dateKey: '2026-10-15',
      at: new Date(2026, 9, 15, 18, 0),
      title: HABIT_REMINDER_TITLE,
      body: 'Treino · 18:00'
    }
  ];

  it('agenda lembrete diário com isExactNotification: true quando permissão concedida', async () => {
    mockCheckExactNotificationSetting.mockResolvedValue({ exact_alarm: 'granted' });

    const ok = await scheduleNativeReminders(dailyItems);

    expect(ok).toBe(true);
    expect(mockChangeExactNotificationSetting).not.toHaveBeenCalled();
    expect(mockSchedule).toHaveBeenCalledWith({
      notifications: [
        expect.objectContaining({
          id: NATIVE_REMINDER_BASE_ID,
          schedule: { at: dailyItems[0].at, allowWhileIdle: true },
          isExactNotification: true
        }),
        expect.objectContaining({
          id: NATIVE_REMINDER_BASE_ID + 1,
          schedule: { at: dailyItems[1].at, allowWhileIdle: true },
          isExactNotification: true
        })
      ]
    });
  });

  it('agenda lembrete diário como inexato sem erro e sem abrir configurações quando permissão negada', async () => {
    mockCheckExactNotificationSetting.mockResolvedValue({ exact_alarm: 'denied' });

    const ok = await scheduleNativeReminders(dailyItems);

    expect(ok).toBe(true);
    expect(mockChangeExactNotificationSetting).not.toHaveBeenCalled();
    expect(mockSchedule).toHaveBeenCalledWith({
      notifications: [
        expect.objectContaining({ id: NATIVE_REMINDER_BASE_ID, isExactNotification: false }),
        expect.objectContaining({ id: NATIVE_REMINDER_BASE_ID + 1, isExactNotification: false })
      ]
    });
  });

  it('cai para inexato se checkExactNotificationSetting falhar', async () => {
    mockCheckExactNotificationSetting.mockRejectedValue(new Error('plugin error'));

    const ok = await scheduleNativeReminders(dailyItems);

    expect(ok).toBe(true);
    expect(mockSchedule).toHaveBeenCalledWith({
      notifications: expect.arrayContaining([
        expect.objectContaining({ isExactNotification: false })
      ])
    });
  });

  it('agenda lembrete por hábito com isExactNotification: true quando permitido e false quando negado', async () => {
    mockCheckExactNotificationSetting.mockResolvedValueOnce({ exact_alarm: 'granted' });
    expect(await scheduleNativeHabitReminders(habitItems)).toBe(true);
    expect(mockSchedule).toHaveBeenLastCalledWith({
      notifications: [expect.objectContaining({ id: 3000, isExactNotification: true })]
    });
    expect(mockChangeExactNotificationSetting).not.toHaveBeenCalled();

    mockCheckExactNotificationSetting.mockResolvedValueOnce({ exact_alarm: 'denied' });
    expect(await scheduleNativeHabitReminders(habitItems)).toBe(true);
    expect(mockCancel).toHaveBeenCalledWith({ notifications: [{ id: 3000 }] });
    expect(mockSchedule).toHaveBeenLastCalledWith({
      notifications: [expect.objectContaining({ id: 3000, isExactNotification: false })]
    });
  });

  it('reagenda lembrete diário ao mudar permissão (granted -> denied) cancelando os IDs anteriores sem duplicar', async () => {
    mockCheckExactNotificationSetting.mockResolvedValueOnce({ exact_alarm: 'granted' });
    await scheduleNativeReminders(dailyItems);
    expect(mockSchedule).toHaveBeenLastCalledWith({
      notifications: [
        expect.objectContaining({ id: 1000, isExactNotification: true }),
        expect.objectContaining({ id: 1001, isExactNotification: true })
      ]
    });

    mockCheckExactNotificationSetting.mockResolvedValueOnce({ exact_alarm: 'denied' });
    await scheduleNativeReminders(dailyItems);
    expect(mockCancel).toHaveBeenCalledTimes(2);
    expect(mockCancel).toHaveBeenLastCalledWith({
      notifications: [1000, 1001, 1002, 1003, 1004, 1005, 1006].map((id) => ({ id }))
    });
    expect(mockSchedule).toHaveBeenLastCalledWith({
      notifications: [
        expect.objectContaining({ id: 1000, isExactNotification: false }),
        expect.objectContaining({ id: 1001, isExactNotification: false })
      ]
    });
  });

  it('não reenvia o lembrete de hoje ao reagendar depois que o horário já passou', () => {
    const habit: Habit = {
      id: 'h1',
      title: 'Ler',
      category: 'Geral',
      icon: 'book',
      frequency: [0, 1, 2, 3, 4, 5, 6],
      createdAt: new Date(2026, 0, 1).getTime()
    };
    const plan = buildNativeReminderPlan({
      now: new Date(2026, 9, 15, 20, 30),
      reminderEnabled: true,
      reminderTime: '20:00',
      weeklySummaryInReminder: false,
      lastSentKey: '2026-10-15',
      scheduledToday: null,
      habits: [habit],
      logs: {}
    });

    expect(plan.immediate).toBeNull();
    expect(plan.scheduled.every((item) => item.offset >= 1)).toBe(true);
  });

  it('openNativeExactAlarmSetting dispara evento para reagendar após voltar da tela do Android', async () => {
    const events: string[] = [];
    const prevWindow = (globalThis as { window?: unknown }).window;
    const target = new EventTarget();
    (globalThis as { window?: unknown }).window = target;
    target.addEventListener(EXACT_ALARM_CHANGED_EVENT, () => events.push(EXACT_ALARM_CHANGED_EVENT));

    try {
      mockChangeExactNotificationSetting.mockResolvedValue({ exact_alarm: 'granted' });
      expect(await openNativeExactAlarmSetting()).toBe(true);
      expect(events).toEqual([EXACT_ALARM_CHANGED_EVENT]);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it('mantém comportamento inalterado na web', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);

    expect(await checkNativeExactAlarm()).toBe(true);
    expect(await openNativeExactAlarmSetting()).toBe(true);
    expect(await scheduleNativeReminders(dailyItems)).toBe(false);
    expect(await scheduleNativeHabitReminders(habitItems)).toBe(false);
    expect(mockCheckExactNotificationSetting).not.toHaveBeenCalled();
    expect(mockChangeExactNotificationSetting).not.toHaveBeenCalled();
    expect(mockSchedule).not.toHaveBeenCalled();
  });
});
