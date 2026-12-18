import { type Habit, type LogsMap, type PomoSession, type SlipsMap } from '@/types/habit';
import { getHabitsForDate } from './analytics';
import { getEffectiveCompletedIds, isAvoid } from './avoid';
import { orderFeaturedFirst } from './bento';
import { addDays, toDateKey } from './dateUtils';
import { getGoalLock } from './pomoGoals';
import { isValidTime } from './settings';
import { isDueOn } from './weekly';

export const WIDGET_SNAPSHOT_VERSION = 1;
export const WIDGET_HIDDEN_TITLE = 'Hábito discreto';

export interface WidgetItemSnapshot {
  id: string;
  title: string;
  icon: string;
  done: boolean;
  hidden: boolean;
  time?: string;
}

export interface WidgetDaySnapshot {
  done: number;
  total: number;
  items: WidgetItemSnapshot[];
}

export interface WidgetSnapshot {
  version: typeof WIDGET_SNAPSHOT_VERSION;
  generatedAt: number;
  private: boolean;
  days: Record<string, WidgetDaySnapshot>;
}

export interface BuildWidgetSnapshotInput {
  now: Date;
  habits: Habit[];
  logs: LogsMap;
  slips: SlipsMap;
  discreet: boolean;
  lockEnabled: boolean;
  pomoSessions?: PomoSession[];
}

/**
 * Campos opcionais previstos pelas specs 01 (`reminderTime`) e 03 (`amountGoal`),
 * lidos de forma defensiva sem exigir alteração no tipo compartilhado `Habit`.
 */
type HabitWithOptionalExtras = Habit & {
  reminderTime?: unknown;
  amountGoal?: unknown;
};

function hasAmountGoal(habit: HabitWithOptionalExtras): boolean {
  return habit.amountGoal !== undefined && habit.amountGoal !== null;
}

function getReminderTime(habit: HabitWithOptionalExtras): string | undefined {
  return typeof habit.reminderTime === 'string' && isValidTime(habit.reminderTime)
    ? habit.reminderTime
    : undefined;
}

function buildDaySnapshot(params: {
  date: Date;
  now: Date;
  habits: Habit[];
  logs: LogsMap;
  slips: SlipsMap;
  pomoSessions: PomoSession[];
  isPrivate: boolean;
}): WidgetDaySnapshot {
  const { date, now, habits, logs, slips, pomoSessions, isPrivate } = params;
  const dateKey = toDateKey(date);

  const scheduledHabits = getHabitsForDate(habits, date);
  const dueHabits = scheduledHabits.filter((h) => isDueOn(h, date, logs));
  const doneIds = getEffectiveCompletedIds(scheduledHabits, dateKey, logs, slips, now);
  const doneCount = dueHabits.filter((h) => doneIds.includes(h.id)).length;
  const totalCount = dueHabits.length;

  // Privacidade: com PIN ou Modo Discreto ativo, nunca expõe lista nem títulos no JSON salvo em SharedPreferences
  if (isPrivate) {
    return {
      done: doneCount,
      total: totalCount,
      items: []
    };
  }

  const completedLogIds = logs[dateKey] || [];
  const orderedDue = orderFeaturedFirst(dueHabits);
  const items: WidgetItemSnapshot[] = [];

  for (const rawHabit of orderedDue) {
    const habit = rawHabit as HabitWithOptionalExtras;
    // Fora do check-in pelo widget: hábitos a evitar e hábitos de quantidade/tempo (spec 03)
    if (isAvoid(habit)) continue;
    if (hasAmountGoal(habit)) continue;

    const done = completedLogIds.includes(habit.id);
    // Hábito com meta do Pomo travando o check não entra na lista marcável do widget
    if (!done && getGoalLock(habit, pomoSessions, dateKey) !== null) continue;

    const hidden = Boolean(habit.hideTitle);
    const time = getReminderTime(habit);

    items.push({
      id: habit.id,
      title: hidden ? WIDGET_HIDDEN_TITLE : habit.title,
      icon: habit.icon || 'target',
      done,
      hidden,
      ...(time ? { time } : {})
    });
  }

  return {
    done: doneCount,
    total: totalCount,
    items
  };
}

/**
 * Monta a foto (snapshot) de hoje e amanhã para o widget nativo do Android.
 * A inclusão de amanhã permite a virada de dia automática mesmo com o app fechado.
 */
export function buildWidgetSnapshot(input: BuildWidgetSnapshotInput): WidgetSnapshot {
  const { now, habits, logs, slips, discreet, lockEnabled, pomoSessions = [] } = input;
  const isPrivate = Boolean(discreet || lockEnabled);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = addDays(today, 1);

  const todayKey = toDateKey(today);
  const tomorrowKey = toDateKey(tomorrow);

  return {
    version: WIDGET_SNAPSHOT_VERSION,
    generatedAt: now.getTime(),
    private: isPrivate,
    days: {
      [todayKey]: buildDaySnapshot({
        date: today,
        now,
        habits,
        logs,
        slips,
        pomoSessions,
        isPrivate
      }),
      [tomorrowKey]: buildDaySnapshot({
        date: tomorrow,
        now,
        habits,
        logs,
        slips,
        pomoSessions,
        isPrivate
      })
    }
  };
}
