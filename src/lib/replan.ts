import { type GracesMap, type Habit, type LogsMap, type PomoTask, type SlipsMap } from '@/types/habit';
import { addDays, toDateKey } from './dateUtils';
import { canUseGrace, type GraceQuota } from './graces';
import { isValidTaskDate, sortActiveTasks } from './tasks';
import { isWeeklyOn } from './weekly';

/** A partir deste horário local (20:00), tarefas abertas de hoje também entram no replanejamento */
export const REPLAN_EVENING_HOUR = 20;

export type ReplanDestination = 'today' | 'tomorrow' | 'none';

export interface TaskMove {
  taskId: string;
  to: ReplanDestination;
}

export interface ReplanGraceCandidate {
  habitId: string;
  dateKey: string;
}

export interface ReplanPlan {
  overdueTasks: PomoTask[];
  todayOpenTasks: PomoTask[];
  graceCandidates: ReplanGraceCandidate[];
}

export interface BuildReplanPlanOptions {
  now: Date;
  tasks: PomoTask[];
  habits: Habit[];
  logs: LogsMap;
  graces: GracesMap;
  slips?: SlipsMap;
  gracesPerMonth: GraceQuota | number;
}

/**
 * Monta o plano de replanejamento para o momento `now`:
 * - tarefas não concluídas com `dueDate` anterior a hoje;
 * - a partir das 20:00, tarefas de hoje ainda abertas;
 * - hábitos de construção (não semanais e não de evitação) devidos ontem, não concluídos,
 *   sem graça e elegíveis segundo `canUseGrace` (janela e cota mensal).
 */
export function buildReplanPlan(opts: BuildReplanPlanOptions): ReplanPlan {
  const { now, tasks, habits, logs, graces, gracesPerMonth } = opts;
  const todayKey = toDateKey(now);
  const yesterday = addDays(now, -1);
  const yesterdayKey = toDateKey(yesterday);

  const overdueTasks = sortActiveTasks(
    tasks.filter((t) => !t.done && !t.deleted && isValidTaskDate(t.dueDate) && t.dueDate < todayKey)
  );

  const todayOpenTasks =
    now.getHours() >= REPLAN_EVENING_HOUR
      ? sortActiveTasks(
          tasks.filter((t) => !t.done && !t.deleted && isValidTaskDate(t.dueDate) && t.dueDate === todayKey)
        )
      : [];

  const graceCandidates: ReplanGraceCandidate[] = [];
  for (const habit of habits) {
    if (habit.archived) continue;
    if (habit.kind === 'avoid') continue;
    // Hábitos semanais não têm falta diária isolada; a graça deles perdoa a semana inteira
    if (isWeeklyOn(habit, yesterday)) continue;
    if (
      canUseGrace({
        habit,
        dateKey: yesterdayKey,
        today: now,
        logs,
        graces,
        perMonth: gracesPerMonth
      })
    ) {
      graceCandidates.push({ habitId: habit.id, dateKey: yesterdayKey });
    }
  }

  return {
    overdueTasks,
    todayOpenTasks,
    graceCandidates
  };
}

/**
 * Define o destino inicial padrão de cada tarefa no modal de replanejamento:
 * - tarefas atrasadas de dias anteriores: 'today' ("Hoje");
 * - tarefas abertas de hoje (noite): 'tomorrow' ("Amanhã").
 */
export function defaultReplanDestinations(plan: ReplanPlan): Record<string, ReplanDestination> {
  const initial: Record<string, ReplanDestination> = {};
  for (const task of plan.overdueTasks) {
    initial[task.id] = 'today';
  }
  for (const task of plan.todayOpenTasks) {
    initial[task.id] = 'tomorrow';
  }
  return initial;
}

/**
 * Aplica movimentações de prazo às tarefas de forma imutável:
 * - atualiza `dueDate` conforme destino ('today' | 'tomorrow' | 'none');
 * - remove `dueTime` sempre que o dia muda (ou quando o prazo é removido);
 * - preserva `dueTime` e a referência original quando a tarefa permanece no mesmo dia;
 * - atualiza `updatedAt` para `now.getTime()` nas tarefas alteradas.
 */
export function applyTaskMoves(tasks: PomoTask[], moves: TaskMove[], now: Date = new Date()): PomoTask[] {
  if (moves.length === 0) return [...tasks];

  const todayKey = toDateKey(now);
  const tomorrowKey = toDateKey(addDays(now, 1));
  const updatedAt = now.getTime();

  const moveByTaskId = new Map<string, ReplanDestination>();
  for (const move of moves) {
    moveByTaskId.set(move.taskId, move.to);
  }

  return tasks.map((task) => {
    const destination = moveByTaskId.get(task.id);
    if (!destination) return task;

    const nextDueDate =
      destination === 'today' ? todayKey : destination === 'tomorrow' ? tomorrowKey : undefined;

    if (task.dueDate === nextDueDate) return task;

    const { dueDate: _prevDate, dueTime: _prevTime, ...rest } = task;
    return {
      ...rest,
      ...(nextDueDate ? { dueDate: nextDueDate } : {}),
      updatedAt
    };
  });
}

export function hasReplanItems(plan: ReplanPlan): boolean {
  return (
    plan.overdueTasks.length > 0 ||
    plan.todayOpenTasks.length > 0 ||
    plan.graceCandidates.length > 0
  );
}

/**
 * Texto curto do aviso de replanejamento no Foco, sem expor títulos de hábitos.
 */
export function formatReplanNoticeText(plan: ReplanPlan): string {
  const overdueCount = plan.overdueTasks.length;
  const habitCount = plan.graceCandidates.length;

  if (overdueCount > 0 && habitCount > 0) {
    const tasksPart = overdueCount === 1 ? '1 tarefa' : `${overdueCount} tarefas`;
    const habitsPart = habitCount === 1 ? '1 hábito' : `${habitCount} hábitos`;
    return `${tasksPart} e ${habitsPart} ficaram de ontem`;
  }
  if (overdueCount > 0) {
    return overdueCount === 1 ? '1 tarefa ficou de ontem' : `${overdueCount} tarefas ficaram de ontem`;
  }
  if (habitCount > 0) {
    return habitCount === 1 ? '1 hábito ficou de ontem' : `${habitCount} hábitos ficaram de ontem`;
  }
  if (plan.todayOpenTasks.length > 0) {
    return 'Ainda dá tempo, ou fica para amanhã?';
  }
  return '';
}
