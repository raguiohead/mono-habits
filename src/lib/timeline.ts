import { type Habit, type HabitPeriod, type LogsMap, type PomoTask, type SlipsMap } from '@/types/habit';
import { getHabitsForDate } from './analytics';
import { avoidDayStatus, isAvoid, type AvoidDayStatus } from './avoid';
import { parseDateKey, toDateKey } from './dateUtils';
import { isHabitHidden } from './discreet';
import { type GoogleCalendarEvent } from './googleCalendarApi';
import { PERIOD_ORDER, groupHabitsByPeriod } from './periods';
import { isValidTime } from './settings';
import { isValidTaskTime } from './tasks';

export const TIMELINE_START_HOUR = 6;
export const TIMELINE_END_HOUR = 24;
export const HABIT_TIMELINE_DURATION_MINUTES = 30;
export const DEFAULT_TASK_TIMELINE_DURATION_MINUTES = 30;
export const POMO_BLOCK_MINUTES = 25;
export const MIN_EVENT_DURATION_MINUTES = 15;
export const MAX_OVERLAP_COLUMNS = 3;
export const NOW_LABEL_COLLISION_MINUTES = 16;

/** Indica se o rótulo da hora cheia colidiria com o rótulo da hora atual na grade */
export function isHourLabelHiddenByNow(hour: number, nowMinutes: number, showNowLine: boolean): boolean {
  if (!showNowLine) return false;
  return Math.abs(nowMinutes - hour * 60) <= NOW_LABEL_COLLISION_MINUTES;
}

export type TimelineItemKind = 'event' | 'habit' | 'task';

export interface TimelineAllDayItem {
  id: string;
  kind: 'event';
  title: string;
  hidden: boolean;
  calendarId: string;
  event: GoogleCalendarEvent;
}

export interface TimelineTimedItem {
  id: string;
  kind: TimelineItemKind;
  title: string;
  hidden: boolean;
  done: boolean;
  startMinutes: number;
  endMinutes: number;
  timeLabel: string;
  /** Coluna 0-based dentro do grupo sobreposto (0..2) */
  column: number;
  /** Total de colunas no grupo sobreposto (1..3) */
  columns: number;
  icon?: string;
  avoidStatus?: AvoidDayStatus;
  habit?: Habit;
  task?: PomoTask;
  event?: GoogleCalendarEvent;
}

export interface TimelineUntimedItem {
  id: string;
  kind: 'habit' | 'task';
  title: string;
  hidden: boolean;
  done: boolean;
  icon?: string;
  avoidStatus?: AvoidDayStatus;
  habit?: Habit;
  task?: PomoTask;
}

export interface TimelineUntimedSection {
  period: HabitPeriod;
  items: TimelineUntimedItem[];
}

export interface TimelineResult {
  allDay: TimelineAllDayItem[];
  timed: TimelineTimedItem[];
  untimed: TimelineUntimedSection[];
}

export interface BuildTimelineInput {
  date: Date | string;
  events: GoogleCalendarEvent[];
  habits: Habit[];
  logs: LogsMap;
  slips?: SlipsMap;
  today?: Date;
  tasks: PomoTask[];
  discreet: boolean;
}

const MINUTES_PER_DAY = 24 * 60;

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(MINUTES_PER_DAY, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatDurationLabel(minutes: number): string {
  const mins = Math.max(1, Math.round(minutes));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${h}h` : `${h}h${String(rem).padStart(2, '0')}`;
}

function allDayEventCoversDate(event: GoogleCalendarEvent, dateKey: string): boolean {
  const startKey = event.start.slice(0, 10);
  const endKey = event.end.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startKey)) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endKey) || endKey <= startKey) {
    return dateKey === startKey;
  }
  // Google Calendar usa `end.date` exclusivo para eventos de dia inteiro
  return dateKey >= startKey && dateKey < endKey;
}

interface RawTimedItem extends Omit<TimelineTimedItem, 'column' | 'columns'> {}

const KIND_ORDER: Record<TimelineItemKind, number> = {
  event: 0,
  habit: 1,
  task: 2
};

function assignOverlapColumns(items: RawTimedItem[]): TimelineTimedItem[] {
  if (items.length === 0) return [];

  const sorted = [...items].sort((a, b) => {
    if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
    const durA = a.endMinutes - a.startMinutes;
    const durB = b.endMinutes - b.startMinutes;
    if (durA !== durB) return durB - durA;
    if (KIND_ORDER[a.kind] !== KIND_ORDER[b.kind]) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    return a.id.localeCompare(b.id);
  });

  // Particiona em clusters conexos de sobreposição
  const clusters: RawTimedItem[][] = [];
  let currentCluster: RawTimedItem[] = [];
  let clusterEnd = -1;

  for (const item of sorted) {
    if (currentCluster.length === 0) {
      currentCluster.push(item);
      clusterEnd = item.endMinutes;
    } else if (item.startMinutes < clusterEnd) {
      currentCluster.push(item);
      if (item.endMinutes > clusterEnd) clusterEnd = item.endMinutes;
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEnd = item.endMinutes;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const placed: TimelineTimedItem[] = [];

  for (const cluster of clusters) {
    // Fim mais recente de cada coluna (até MAX_OVERLAP_COLUMNS)
    const columnEnds: number[] = [];
    const assignedCols: number[] = [];

    for (const item of cluster) {
      let chosenCol = -1;
      for (let c = 0; c < columnEnds.length; c++) {
        if (columnEnds[c] <= item.startMinutes) {
          chosenCol = c;
          break;
        }
      }

      if (chosenCol === -1) {
        if (columnEnds.length < MAX_OVERLAP_COLUMNS) {
          chosenCol = columnEnds.length;
          columnEnds.push(item.endMinutes);
        } else {
          // Já estamos no limite de 3 colunas: encaixa na coluna que libera mais cedo
          let earliestCol = 0;
          for (let c = 1; c < columnEnds.length; c++) {
            if (columnEnds[c] < columnEnds[earliestCol]) {
              earliestCol = c;
            }
          }
          chosenCol = earliestCol;
          columnEnds[chosenCol] = Math.max(columnEnds[chosenCol], item.endMinutes);
        }
      } else {
        columnEnds[chosenCol] = item.endMinutes;
      }

      assignedCols.push(chosenCol);
    }

    const totalCols = Math.min(MAX_OVERLAP_COLUMNS, Math.max(1, columnEnds.length));
    for (let i = 0; i < cluster.length; i++) {
      placed.push({
        ...cluster[i],
        column: assignedCols[i],
        columns: totalCols
      });
    }
  }

  return placed;
}

/**
 * Constrói a estrutura pura da linha do tempo do dia, combinando:
 * - eventos do Google Agenda (dia inteiro em `allDay`, com horário em `timed`);
 * - hábitos programados do dia (com `reminderTime` em `timed` de 30 min; sem horário em `untimed` por período);
 * - tarefas do dia (com `dueTime` em `timed`; só com `dueDate` em `untimed`);
 * - colunas de sobreposição (até 3) e proteção do Modo Discreto / hábitos ocultos.
 */
export function buildTimeline(input: BuildTimelineInput): TimelineResult {
  const dateObj = typeof input.date === 'string' ? parseDateKey(input.date) : input.date;
  const dateKey = typeof input.date === 'string' ? input.date : toDateKey(dateObj);
  const { events, habits, logs, tasks, discreet } = input;
  const slips = input.slips ?? {};
  const effectiveToday = input.today ?? new Date();

  const dayStartMs = new Date(
    dateObj.getFullYear(),
    dateObj.getMonth(),
    dateObj.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const dayEndMs = new Date(
    dateObj.getFullYear(),
    dateObj.getMonth(),
    dateObj.getDate() + 1,
    0,
    0,
    0,
    0
  ).getTime();

  const allDay: TimelineAllDayItem[] = [];
  const rawTimed: RawTimedItem[] = [];

  // 1. Eventos do Google Agenda
  for (const event of events) {
    if (event.allDay) {
      if (!allDayEventCoversDate(event, dateKey)) continue;
      allDay.push({
        id: `event:${event.calendarId}:${event.id}`,
        kind: 'event',
        title: discreet ? 'Evento' : event.summary || '(Sem título)',
        hidden: discreet,
        calendarId: event.calendarId,
        event
      });
      continue;
    }

    const startMs = Date.parse(event.start);
    const parsedEndMs = Date.parse(event.end);
    if (!Number.isFinite(startMs)) continue;
    const endMs = Number.isFinite(parsedEndMs) && parsedEndMs > startMs ? parsedEndMs : startMs + MIN_EVENT_DURATION_MINUTES * 60_000;

    if (endMs <= dayStartMs || startMs >= dayEndMs) continue;

    const clampedStartMs = Math.max(dayStartMs, startMs);
    const clampedEndMs = Math.min(dayEndMs, endMs);
    const startMinutes = Math.floor((clampedStartMs - dayStartMs) / 60_000);
    const rawEndMinutes = Math.ceil((clampedEndMs - dayStartMs) / 60_000);
    const endMinutes = Math.min(
      MINUTES_PER_DAY,
      Math.max(startMinutes + MIN_EVENT_DURATION_MINUTES, rawEndMinutes)
    );

    rawTimed.push({
      id: `event:${event.calendarId}:${event.id}`,
      kind: 'event',
      title: discreet ? 'Evento' : event.summary || '(Sem título)',
      hidden: discreet,
      done: false,
      startMinutes,
      endMinutes,
      timeLabel: `${formatMinutesToHHMM(startMinutes)}–${formatMinutesToHHMM(endMinutes)}`,
      event
    });
  }

  // 2. Hábitos programados para a data
  const activeHabits = habits.filter((h) => !h.archived);
  const scheduledHabits = getHabitsForDate(activeHabits, dateObj);
  const completedIds = new Set(logs[dateKey] || []);

  const untimedHabits: Habit[] = [];

  const habitState = (habit: Habit): { done: boolean; avoidStatus?: AvoidDayStatus } => {
    if (!isAvoid(habit)) {
      return { done: completedIds.has(habit.id) };
    }
    const status = avoidDayStatus(habit, dateKey, effectiveToday, slips);
    return {
      done: status === 'clean' || status === 'in-progress',
      avoidStatus: status
    };
  };

  for (const habit of scheduledHabits) {
    const hidden = isHabitHidden(habit, discreet);
    const { done, avoidStatus } = habitState(habit);

    if (isValidTime(habit.reminderTime)) {
      const startMinutes = parseTimeToMinutes(habit.reminderTime);
      const endMinutes = Math.min(MINUTES_PER_DAY, startMinutes + HABIT_TIMELINE_DURATION_MINUTES);
      rawTimed.push({
        id: `habit:${habit.id}`,
        kind: 'habit',
        title: hidden ? '' : habit.title,
        hidden,
        done,
        startMinutes,
        endMinutes,
        timeLabel: `${habit.reminderTime} · ${formatDurationLabel(HABIT_TIMELINE_DURATION_MINUTES)}`,
        icon: habit.icon,
        ...(avoidStatus ? { avoidStatus } : {}),
        habit
      });
    } else {
      untimedHabits.push(habit);
    }
  }

  // 3. Tarefas com prazo na data
  const untimedTasks: TimelineUntimedItem[] = [];
  for (const task of tasks) {
    if (task.deleted || task.dueDate !== dateKey) continue;
    const title = discreet ? '••••• (Tarefa)' : task.title;

    if (isValidTaskTime(task.dueTime)) {
      const startMinutes = parseTimeToMinutes(task.dueTime);
      const duration =
        typeof task.estimatedPomos === 'number' && Number.isFinite(task.estimatedPomos) && task.estimatedPomos > 0
          ? Math.round(task.estimatedPomos * POMO_BLOCK_MINUTES)
          : DEFAULT_TASK_TIMELINE_DURATION_MINUTES;
      const endMinutes = Math.min(MINUTES_PER_DAY, startMinutes + duration);

      rawTimed.push({
        id: `task:${task.id}`,
        kind: 'task',
        title,
        hidden: discreet,
        done: Boolean(task.done),
        startMinutes,
        endMinutes,
        timeLabel: `${task.dueTime} · ${formatDurationLabel(duration)}`,
        task
      });
    } else {
      untimedTasks.push({
        id: `task:${task.id}`,
        kind: 'task',
        title,
        hidden: discreet,
        done: Boolean(task.done),
        task
      });
    }
  }

  // 4. Agrupamento de itens sem horário por período
  const { sections } = groupHabitsByPeriod(untimedHabits);
  const byPeriod = new Map<HabitPeriod, TimelineUntimedItem[]>();

  for (const section of sections) {
    byPeriod.set(
      section.period,
      section.habits.map((habit) => {
        const hidden = isHabitHidden(habit, discreet);
        const { done, avoidStatus } = habitState(habit);
        return {
          id: `habit:${habit.id}`,
          kind: 'habit',
          title: hidden ? '' : habit.title,
          hidden,
          done,
          icon: habit.icon,
          ...(avoidStatus ? { avoidStatus } : {}),
          habit
        };
      })
    );
  }

  if (untimedTasks.length > 0) {
    byPeriod.set('any', [...(byPeriod.get('any') ?? []), ...untimedTasks]);
  }

  const untimed: TimelineUntimedSection[] = PERIOD_ORDER.filter((p) => (byPeriod.get(p)?.length ?? 0) > 0).map(
    (period) => ({
      period,
      items: byPeriod.get(period)!
    })
  );

  const timed = assignOverlapColumns(rawTimed);

  return {
    allDay,
    timed,
    untimed
  };
}
