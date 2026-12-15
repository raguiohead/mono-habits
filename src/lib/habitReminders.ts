import { type Habit, type HabitPeriod, type LogsMap, type SlipsMap } from '@/types/habit';
import { getHabitsForDate } from './analytics';
import { addDays, toDateKey } from './dateUtils';
import { isHabitHidden } from './discreet';
import { isValidTime } from './settings';
import { isDueOn } from './weekly';

/** Faixa fixa de IDs nativos reservados para lembretes individuais por hábito (3000–3999) */
export const HABIT_REMINDER_BASE_ID = 3000;
export const HABIT_REMINDER_MAX_HABITS = 100;
export const HABIT_REMINDER_MAX_DAYS = 10;

/** Janela (em minutos) para disparar o lembrete individual na web caso o timer atrase em segundo plano */
export const WEB_REMINDER_WINDOW_MINUTES = 15;

export const HABIT_REMINDER_TITLE = 'MONO // HABITS';

export interface HabitReminderItem {
  id: number;
  habitId: string;
  dateKey: string;
  at: Date;
  title: string;
  body: string;
}

export interface BuildHabitReminderPlanOptions {
  now: Date;
  habits: Habit[];
  logs: LogsMap;
  slips?: SlipsMap;
  isDiscreetAt: (at: Date) => boolean;
  days?: number;
}

/** Valida horário de lembrete ('HH:MM' 24h); qualquer valor inválido vira undefined */
export function normalizeReminderTime(value: unknown): string | undefined {
  return isValidTime(value) ? value : undefined;
}

/** Remove `reminderTime` inválido de um hábito lido do armazenamento local ou do Firestore */
export function withSanitizedReminderTime<T extends { reminderTime?: unknown }>(habit: T): T {
  if (!('reminderTime' in habit)) return habit;
  const { reminderTime, ...rest } = habit;
  const clean = normalizeReminderTime(reminderTime);
  return (clean ? { ...rest, reminderTime: clean } : rest) as T;
}

/** Horário padrão sugerido conforme o período do dia do hábito */
export function defaultReminderTimeForPeriod(period?: HabitPeriod): string {
  if (period === 'morning') return '08:00';
  if (period === 'afternoon') return '14:00';
  if (period === 'evening') return '20:00';
  return '20:00';
}

function formatReminderBody(habit: Pick<Habit, 'title' | 'hideTitle'>, time: string, discreet: boolean): string {
  if (isHabitHidden(habit, discreet)) {
    return `Hora de um hábito · ${time}`;
  }
  return `${habit.title} · ${time}`;
}

/**
 * Monta o plano de lembretes individuais por hábito para os próximos `days` dias (padrão 7).
 * - Inclui apenas hábitos ativos (`!archived`), `kind !== 'avoid'` e com `reminderTime` válido.
 * - Respeita `getHabitsForDate` e `isDueOn` (pula dias fora da frequência e semanas já cumpridas).
 * - Hoje: pula se o horário já passou (`at <= now`) ou se o hábito já foi concluído em `logs[todayKey]`.
 * - Modo Discreto / `hideTitle`: nunca expõe o título do hábito no corpo da notificação.
 * - IDs estáveis na faixa 3000–3999: `3000 + dayOffset * 100 + índice` (lista ordenada por `createdAt`, máx. 100).
 */
export function buildHabitReminderPlan(opts: BuildHabitReminderPlanOptions): HabitReminderItem[] {
  const { now, habits, logs, isDiscreetAt, days = 7 } = opts;
  const totalDays = Math.min(HABIT_REMINDER_MAX_DAYS, Math.max(0, Math.floor(days)));
  if (totalDays === 0) return [];

  const eligible = habits
    .filter((h) => !h.archived && h.kind !== 'avoid' && isValidTime(h.reminderTime))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id.localeCompare(b.id));

  if (eligible.length === 0) return [];

  let capped = eligible;
  if (eligible.length > HABIT_REMINDER_MAX_HABITS) {
    console.warn(
      `[Lembretes] Limite de ${HABIT_REMINDER_MAX_HABITS} hábitos com lembrete excedido (${eligible.length}); os excedentes serão ignorados.`
    );
    capped = eligible.slice(0, HABIT_REMINDER_MAX_HABITS);
  }

  const indexById = new Map<string, number>();
  capped.forEach((h, idx) => indexById.set(h.id, idx));

  const items: HabitReminderItem[] = [];

  for (let dayOffset = 0; dayOffset < totalDays; dayOffset++) {
    const date = dayOffset === 0 ? now : addDays(now, dayOffset);
    const dateKey = toDateKey(date);
    const doneOnDay = logs[dateKey] || [];
    const checkLogs: LogsMap = dayOffset === 0 ? logs : { ...logs, [dateKey]: [] };
    const scheduledForDate = getHabitsForDate(capped, date);

    for (const habit of scheduledForDate) {
      if (dayOffset === 0 && doneOnDay.includes(habit.id)) continue;
      if (!isDueOn(habit, date, checkLogs)) continue;

      const time = habit.reminderTime!;
      const [hours, minutes] = time.split(':').map(Number);
      const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes, 0, 0);

      if (dayOffset === 0 && at.getTime() <= now.getTime()) continue;

      const habitIndex = indexById.get(habit.id)!;
      const id = HABIT_REMINDER_BASE_ID + dayOffset * HABIT_REMINDER_MAX_HABITS + habitIndex;

      items.push({
        id,
        habitId: habit.id,
        dateKey,
        at,
        title: HABIT_REMINDER_TITLE,
        body: formatReminderBody(habit, time, isDiscreetAt(at))
      });
    }
  }

  return items;
}

export interface DueWebHabitReminder {
  habit: Habit;
  dateKey: string;
  time: string;
  sentToken: string;
  title: string;
  body: string;
  tag: string;
}

/**
 * Seleciona lembretes individuais que devem disparar agora na web/PWA
 * (app aberto ou em segundo plano): horário já chegou dentro da janela de tolerância,
 * hábito devido e pendente hoje, e ainda não enviado para este dia+horário.
 */
export function getDueWebHabitReminders(opts: {
  now: Date;
  habits: Habit[];
  logs: LogsMap;
  slips?: SlipsMap;
  isDiscreetAt: (at: Date) => boolean;
  sentMap: Record<string, string>;
}): DueWebHabitReminder[] {
  const { now, habits, logs, isDiscreetAt, sentMap } = opts;
  const todayKey = toDateKey(now);
  const doneToday = logs[todayKey] || [];
  const minutesNow = now.getHours() * 60 + now.getMinutes();

  const eligible = habits.filter((h) => !h.archived && h.kind !== 'avoid' && isValidTime(h.reminderTime));
  const scheduledToday = getHabitsForDate(eligible, now);

  const due: DueWebHabitReminder[] = [];
  for (const habit of scheduledToday) {
    if (doneToday.includes(habit.id)) continue;
    if (!isDueOn(habit, now, logs)) continue;

    const time = habit.reminderTime!;
    const [hours, minutes] = time.split(':').map(Number);
    const targetMinutes = hours * 60 + minutes;
    const elapsed = minutesNow - targetMinutes;
    if (elapsed < 0 || elapsed >= WEB_REMINDER_WINDOW_MINUTES) continue;

    const sentToken = `${todayKey}|${time}`;
    if (sentMap[habit.id] === sentToken) continue;

    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);
    const discreet = isDiscreetAt(at) || isDiscreetAt(now);

    due.push({
      habit,
      dateKey: todayKey,
      time,
      sentToken,
      title: HABIT_REMINDER_TITLE,
      body: formatReminderBody(habit, time, discreet),
      tag: `habit-reminder-${habit.id}-${todayKey}`
    });
  }

  return due;
}
