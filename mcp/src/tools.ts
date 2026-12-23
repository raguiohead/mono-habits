import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  AMOUNT_UNIT_MAX,
  MAX_AMOUNT_STEP,
  MAX_AMOUNT_TARGET,
  MIN_AMOUNT_STEP,
  MIN_AMOUNT_TARGET,
  amountLabel,
  evaluateAmountCompletion,
  getAmountStep,
  getProgress,
  isAmountComplete,
  setProgress as setProgressValue
} from '@/lib/amountGoals';
import {
  calculateBestStreak,
  calculateDailyProgress,
  calculateRetentionRate,
  calculateStreak,
  countPerfectDays,
  generateHeatmapDays,
  getBestCurrentStreak,
  getBestStreak,
  getHabitsForDate,
  getWeeklyStreakSummary
} from '@/lib/analytics';
import {
  addSlip,
  avoidDayStatus,
  canSlipOn,
  getEffectiveCompletedIds,
  isAvoid,
  removeSlip
} from '@/lib/avoid';
import { addDays, toDateKey } from '@/lib/dateUtils';
import { HIDDEN_LABEL } from '@/lib/discreet';
import {
  GOAL_ID_MAX,
  GOAL_KIND_LABEL,
  GOAL_NOTE_MAX,
  GOAL_TITLE_MAX,
  GOAL_UNIT_MAX,
  MAX_GOAL_CURRENT,
  MAX_GOAL_TARGET,
  MIN_GOAL_CURRENT,
  MIN_GOAL_TARGET,
  PACE_LABEL,
  computeGoalProgress,
  formatGoalDeadline,
  formatGoalValue,
  isAutomaticGoal,
  newGoalId,
  normalizeGoal
} from '@/lib/goals';
import { GRACE_BLOCK_MESSAGE, addGrace, getGraceBlock, isGraced } from '@/lib/graces';
import { HABIT_DESCRIPTION_MAX } from '@/lib/habitDescription';
import { HABIT_ICON_KEYS, HABIT_ICON_LIST } from '@/lib/habitIcons';
import { buildHabitRecord } from '@/lib/habitRecord';
import { CLARITY_LABELS, monolithState } from '@/lib/monolith';
import { PERIOD_LABEL, groupHabitsByPeriod, normalizePeriod } from '@/lib/periods';
import { formatDuration } from '@/lib/pomo';
import { getGoalLock } from '@/lib/pomoGoals';
import { parseQuickTask } from '@/lib/quickParse';
import { applyTaskMoves, buildReplanPlan, formatReplanNoticeText, type ReplanDestination } from '@/lib/replan';
import {
  DEFAULT_TASK_POMOS,
  MAX_TASK_NOTES_LENGTH,
  MAX_TASK_POMOS,
  MAX_TASK_TITLE_LENGTH,
  MIN_TASK_POMOS,
  applyTaskUpdate,
  createPomoTask,
  isTaskOverdue,
  markTaskDeleted,
  setTaskDone,
  sortActiveTasks
} from '@/lib/tasks';
import { isWeeklyOn, weekStartKey, weekStatus } from '@/lib/weekly';
import type { Goal, GoalCadence, GoalKind } from '@/types/goal';
import type { GraphRange, Habit, PomoTask } from '@/types/habit';
import { resolveDateKey, resolveNow } from './dates.js';
import type { MonoHabitsStore, UserSnapshot } from './store.js';

const DATE_KEY_SCHEMA = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato YYYY-MM-DD')
  .describe('Data local no formato YYYY-MM-DD');

const TIME_KEY_SCHEMA = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato HH:MM (24h)')
  .describe('Horário local no formato HH:MM (24h)');

const TIMEZONE_SCHEMA = z
  .string()
  .min(1)
  .max(80)
  .optional()
  .describe('Fuso horário IANA opcional (ex.: "America/Sao_Paulo"). Padrão: fuso local do sistema.');

const TODAY_SCHEMA = DATE_KEY_SCHEMA.optional().describe(
  'Data local de referência no formato YYYY-MM-DD (evita erro de virada de dia).'
);

export interface ToolContext {
  store: MonoHabitsStore;
  showHidden: boolean;
  clock?: () => Date;
}

function jsonResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }]
  };
}

function errorResult(err: unknown) {
  const raw = err instanceof Error ? err.message : String(err);
  let message = raw;
  if (/permission[-_ ]denied|missing or insufficient permissions/i.test(raw)) {
    message =
      'Permissão negada pelas regras do Firestore. Verifique se você está logado na conta correta (mono-habits-mcp whoami) e se os dados enviados são válidos.';
  } else if (/unauthenticated|invalid[-_ ]id[-_ ]token|token[-_ ]expired/i.test(raw)) {
    message = 'Sessão expirada ou inválida. Execute "mono-habits-mcp login" novamente.';
  }
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: message }]
  };
}

function maskTitle(habit: Pick<Habit, 'title' | 'hideTitle'>, showHidden: boolean): string {
  return habit.hideTitle && !showHidden ? HIDDEN_LABEL : habit.title;
}

function maskDescription(habit: Pick<Habit, 'description' | 'hideTitle'>, showHidden: boolean): string | undefined {
  if (!habit.description) return undefined;
  return habit.hideTitle && !showHidden ? undefined : habit.description;
}

function formatHabitSummary(
  habit: Habit,
  showHidden: boolean,
  extra?: Record<string, unknown>
) {
  const hidden = Boolean(habit.hideTitle) && !showHidden;
  const description = maskDescription(habit, showHidden);
  return {
    id: habit.id,
    title: maskTitle(habit, showHidden),
    hiddenTitle: hidden,
    category: habit.category,
    icon: habit.icon,
    kind: isAvoid(habit) ? 'avoid' : 'build',
    period: normalizePeriod(habit.period),
    periodLabel: PERIOD_LABEL[normalizePeriod(habit.period)],
    frequency: habit.frequency,
    archived: Boolean(habit.archived),
    ...(description ? { description } : {}),
    ...(habit.reminderTime ? { reminderTime: habit.reminderTime } : {}),
    ...(habit.amountGoal ? { amountGoal: habit.amountGoal } : {}),
    ...(habit.pomoGoal ? { pomoGoal: habit.pomoGoal } : {}),
    ...(habit.weeklyTarget !== undefined ? { weeklyTarget: habit.weeklyTarget } : {}),
    createdAt: habit.createdAt,
    ...extra
  };
}

function formatTaskSummary(task: PomoTask, now: Date) {
  return {
    id: task.id,
    title: task.title,
    ...(task.notes ? { notes: task.notes } : {}),
    ...(task.dueDate ? { dueDate: task.dueDate } : {}),
    ...(task.dueTime ? { dueTime: task.dueTime } : {}),
    estimatedPomos: task.estimatedPomos,
    done: task.done,
    ...(task.doneAt !== undefined ? { doneAt: task.doneAt } : {}),
    overdue: isTaskOverdue(task, now),
    order: task.order,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    ...(task.google ? { syncedWithGoogle: true } : {})
  };
}

function nextTaskOrder(tasks: PomoTask[]): number {
  const active = tasks.filter((t) => !t.deleted && !t.done);
  return active.reduce((max, t) => Math.max(max, t.order ?? 0), -1) + 1;
}

const GOAL_KIND_SCHEMA = z.enum(['manual', 'habit-days', 'habit-amount', 'intention']);
const GOAL_CADENCE_SCHEMA = z.enum(['total', 'week']);
const GOAL_GROUP_SCHEMA = z.enum(['active', 'done', 'ended', 'archived']);
const HIDDEN_GOAL_LABEL = 'Meta oculta';

function nextUpdatedAt(previous: number): number {
  return Math.max(Date.now(), previous + 1);
}

function validateGoalHabit(
  kind: GoalKind,
  habitId: string | undefined,
  habits: Habit[]
): { habit?: Habit; error?: string } {
  if (isAutomaticGoal({ kind })) {
    if (!habitId) {
      return {
        error:
          kind === 'habit-amount'
            ? 'Metas do tipo "habit-amount" exigem um hábito ligado com meta de quantidade ou tempo (amountGoal).'
            : 'Metas do tipo "habit-days" exigem um hábito ligado (habitId).'
      };
    }
    const habit = habits.find((h) => h.id === habitId);
    if (!habit) {
      return { error: `Hábito ligado não encontrado: "${habitId}".` };
    }
    if (kind === 'habit-amount' && !habit.amountGoal) {
      return {
        error: `O hábito "${habitId}" não possui meta de quantidade ou tempo (amountGoal). Escolha um hábito com meta numérica ou use o tipo "habit-days".`
      };
    }
    return { habit };
  }

  if (habitId) {
    const habit = habits.find((h) => h.id === habitId);
    if (!habit) {
      return { error: `Hábito ligado não encontrado: "${habitId}".` };
    }
    return { habit };
  }
  return {};
}

function formatGoalSummary(
  goal: Goal,
  snap: Pick<UserSnapshot, 'habits' | 'logs' | 'progress' | 'slips'>,
  now: Date,
  showHidden: boolean
) {
  const habit = goal.habitId ? snap.habits.find((h) => h.id === goal.habitId) : undefined;
  const hidden = Boolean(habit?.hideTitle) && !showHidden;
  const progress = computeGoalProgress(goal, snap.habits, snap.logs, snap.progress, snap.slips, now);
  const valueLabel = formatGoalValue(goal, progress, habit, hidden);
  const deadlineLabel = formatGoalDeadline(goal, now);

  return {
    id: goal.id,
    title: hidden ? HIDDEN_GOAL_LABEL : goal.title,
    hiddenTitle: hidden,
    ...(goal.note && !hidden ? { note: goal.note } : {}),
    kind: goal.kind,
    kindLabel: GOAL_KIND_LABEL[goal.kind],
    ...(goal.habitId
      ? {
          habitId: goal.habitId,
          ...(habit
            ? {
                habitTitle: maskTitle(habit, showHidden),
                habitArchived: Boolean(habit.archived)
              }
            : {})
        }
      : {}),
    ...(goal.target !== undefined ? { target: goal.target } : {}),
    ...(goal.unit && !hidden ? { unit: goal.unit } : {}),
    ...(goal.cadence !== undefined ? { cadence: goal.cadence } : {}),
    ...(goal.current !== undefined ? { current: goal.current } : {}),
    startDate: goal.startDate,
    endDate: goal.endDate,
    archived: Boolean(goal.archived),
    ...(goal.doneAt !== undefined ? { doneAt: goal.doneAt } : {}),
    createdAt: goal.createdAt,
    updatedAt: goal.updatedAt,
    progress: {
      current: progress.current,
      target: progress.target,
      percent: progress.percent,
      reached: progress.reached,
      group: progress.group,
      remainingDays: progress.remainingDays,
      deadlineLabel,
      valueLabel,
      pace: progress.pace,
      paceLabel: progress.pace ? PACE_LABEL[progress.pace] : null,
      habitMissing: progress.habitMissing,
      ...(goal.cadence === 'week'
        ? {
            currentWeekKey: progress.currentWeekKey,
            weeksMet: progress.weeksMet,
            weeksTotal: progress.weeksTotal
          }
        : {})
    }
  };
}

export function registerAllTools(server: McpServer, ctx: ToolContext): void {
  const nowInstant = () => (ctx.clock ? ctx.clock() : new Date());

  // ---------- LEITURA ----------

  server.registerTool(
    'list_habit_icons',
    {
      title: 'Listar ícones de hábito',
      description: 'Lista as chaves e rótulos oficiais de ícones aceitos ao criar um hábito.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async () => jsonResult({ icons: HABIT_ICON_LIST })
  );

  server.registerTool(
    'get_today',
    {
      title: 'Resumo de hoje',
      description:
        'Retorna os hábitos agendados para hoje agrupados por período, progresso (x de y e %), tarefas de hoje e avisos de replanejamento (tarefas atrasadas e hábitos perdidos ontem elegíveis para dia de graça).',
      inputSchema: {
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const todayKey = toDateKey(now);
        const snap = await ctx.store.loadSnapshot();

        const habitsForDay = getHabitsForDate(snap.habits, now);
        const effectiveDoneIds = getEffectiveCompletedIds(snap.habits, todayKey, snap.logs, snap.slips, now);
        const completedCount = habitsForDay.filter((h) => effectiveDoneIds.includes(h.id)).length;
        const percentage = calculateDailyProgress(habitsForDay, effectiveDoneIds);
        const grouped = groupHabitsByPeriod(habitsForDay);

        const periods = grouped.sections.map((section) => ({
          period: section.period,
          label: PERIOD_LABEL[section.period],
          habits: section.habits.map((h) => {
            const done = effectiveDoneIds.includes(h.id);
            const currentAmount = h.amountGoal ? getProgress(snap.progress, todayKey, h.id) : undefined;
            const avoidStatus = isAvoid(h) ? avoidDayStatus(h, todayKey, now, snap.slips) : undefined;
            return formatHabitSummary(h, ctx.showHidden, {
              done,
              graced: isGraced(snap.graces, todayKey, h.id),
              ...(avoidStatus ? { avoidStatus } : {}),
              ...(h.amountGoal
                ? {
                    progressValue: currentAmount ?? 0,
                    progressLabel: amountLabel(h, currentAmount ?? 0, Boolean(h.hideTitle) && !ctx.showHidden)
                  }
                : {})
            });
          })
        }));

        const visibleTasks = snap.tasks.filter((t) => !t.deleted);
        const todayTasks = sortActiveTasks(visibleTasks.filter((t) => t.dueDate === todayKey && !t.done)).map((t) =>
          formatTaskSummary(t, now)
        );

        const plan = buildReplanPlan({
          now,
          tasks: visibleTasks,
          habits: snap.habits,
          logs: snap.logs,
          graces: snap.graces,
          slips: snap.slips,
          gracesPerMonth: 2
        });

        return jsonResult({
          date: todayKey,
          progress: {
            completed: completedCount,
            total: habitsForDay.length,
            percentage
          },
          groupedByPeriod: grouped.grouped,
          periods,
          tasksToday: todayTasks,
          replan: {
            notice: formatReplanNoticeText(plan),
            overdueTasks: plan.overdueTasks.map((t) => formatTaskSummary(t, now)),
            todayOpenTasksCount: plan.todayOpenTasks.length,
            graceCandidates: plan.graceCandidates.map((c) => {
              const habit = snap.habits.find((h) => h.id === c.habitId);
              return {
                habitId: c.habitId,
                title: habit ? maskTitle(habit, ctx.showHidden) : c.habitId,
                dateKey: c.dateKey
              };
            })
          }
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'list_habits',
    {
      title: 'Listar hábitos',
      description:
        'Lista hábitos ativos e/ou arquivados com tipo (build/avoid), frequência, período, meta, lembrete, ofensiva atual e melhor ofensiva.',
      inputSchema: {
        includeArchived: z
          .boolean()
          .optional()
          .default(false)
          .describe('Incluir hábitos arquivados na listagem.'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ includeArchived, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();
        const filtered = includeArchived ? snap.habits : snap.habits.filter((h) => !h.archived);

        const habits = filtered.map((h) => {
          const streak = calculateStreak(h, snap.logs, now, snap.graces, snap.slips);
          const bestStreak = calculateBestStreak(h, snap.logs, now, snap.graces, snap.slips);
          const weekly = isWeeklyOn(h, now) ? weekStatus(h, weekStartKey(now), snap.logs, snap.graces) : null;
          return formatHabitSummary(h, ctx.showHidden, {
            currentStreak: streak,
            bestStreak,
            streakUnit: isWeeklyOn(h, now) ? 'weeks' : 'days',
            ...(weekly ? { currentWeek: weekly } : {})
          });
        });

        return jsonResult({ count: habits.length, habits });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'get_habit',
    {
      title: 'Detalhes de um hábito',
      description: 'Retorna os detalhes completos de um hábito pelo ID e o histórico dos últimos N dias.',
      inputSchema: {
        habitId: z.string().min(1).max(100).describe('ID do hábito'),
        days: z
          .number()
          .int()
          .min(1)
          .max(90)
          .optional()
          .default(14)
          .describe('Quantidade de dias recentes para retornar (1 a 90, padrão 14).'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ habitId, days, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();
        const habit = snap.habits.find((h) => h.id === habitId);
        if (!habit) {
          return errorResult(new Error(`Hábito não encontrado: "${habitId}".`));
        }

        const history = [];
        for (let i = days - 1; i >= 0; i--) {
          const d = addDays(now, -i);
          const key = toDateKey(d);
          if (isAvoid(habit)) {
            history.push({
              date: key,
              status: avoidDayStatus(habit, key, now, snap.slips)
            });
          } else {
            const done = (snap.logs[key] || []).includes(habit.id);
            const graced = isGraced(snap.graces, key, habit.id);
            const amount = habit.amountGoal ? getProgress(snap.progress, key, habit.id) : undefined;
            history.push({
              date: key,
              done,
              graced,
              ...(amount !== undefined ? { progressValue: amount } : {})
            });
          }
        }

        return jsonResult({
          habit: formatHabitSummary(habit, ctx.showHidden, {
            currentStreak: calculateStreak(habit, snap.logs, now, snap.graces, snap.slips),
            bestStreak: calculateBestStreak(habit, snap.logs, now, snap.graces, snap.slips),
            streakUnit: isWeeklyOn(habit, now) ? 'weeks' : 'days'
          }),
          history
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'get_stats',
    {
      title: 'Estatísticas e Monólito',
      description:
        'Retorna estatísticas do período (7, 15, 30, 90 ou 365 dias): taxa de conclusão, dias perfeitos, maior ofensiva, resumo semanal e estado do Monólito (nível e nitidez).',
      inputSchema: {
        range: z
          .union([z.literal(7), z.literal(15), z.literal(30), z.literal(90), z.literal(365)])
          .optional()
          .default(30)
          .describe('Período em dias: 7, 15, 30, 90 ou 365 (padrão 30).'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ range, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();
        const r = range as GraphRange;

        const heatmap = generateHeatmapDays(snap.habits, snap.logs, now, r, snap.graces, snap.slips);
        const completionRate = calculateRetentionRate(heatmap, r);
        const perfectDays = countPerfectDays(heatmap);
        const bestStreak = getBestStreak(snap.habits, snap.logs, now, snap.graces, snap.slips);
        const currentBestStreak = getBestCurrentStreak(snap.habits, snap.logs, now, snap.graces, snap.slips);
        const weeklyStreaks = getWeeklyStreakSummary(snap.habits, snap.logs, now, snap.graces);
        const monolith = monolithState({
          habits: snap.habits,
          logs: snap.logs,
          slips: snap.slips,
          graces: snap.graces,
          today: now
        });

        return jsonResult({
          rangeDays: r,
          referenceDate: toDateKey(now),
          completionRate,
          perfectDays,
          bestStreakDays: bestStreak,
          currentBestStreakDays: currentBestStreak,
          weeklyStreaks,
          monolith: {
            level: monolith.level,
            layers: monolith.layers,
            nextAt: monolith.nextAt,
            remaining: monolith.remaining,
            totalCompletions: monolith.total,
            clarity: monolith.clarity,
            clarityLabel: CLARITY_LABELS[monolith.clarity],
            weekRate: monolith.weekRate,
            activeDaysLastWeek: monolith.activeDaysLastWeek
          }
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'list_tasks',
    {
      title: 'Listar tarefas',
      description: 'Lista tarefas (pendentes, concluídas ou todas), com filtro opcional por data ou intervalo.',
      inputSchema: {
        status: z
          .enum(['pending', 'done', 'all'])
          .optional()
          .default('pending')
          .describe('Filtrar por status: pending (padrão), done ou all.'),
        date: DATE_KEY_SCHEMA.optional().describe('Filtrar tarefas com vencimento exato nesta data.'),
        from: DATE_KEY_SCHEMA.optional().describe('Data inicial do intervalo (inclusiva).'),
        to: DATE_KEY_SCHEMA.optional().describe('Data final do intervalo (inclusiva).'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ status, date, from, to, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const all = (await ctx.store.listAllTasks()).filter((t) => !t.deleted);

        let filtered = all;
        if (status === 'pending') filtered = filtered.filter((t) => !t.done);
        else if (status === 'done') filtered = filtered.filter((t) => t.done);

        if (date) {
          filtered = filtered.filter((t) => t.dueDate === date);
        } else {
          if (from) filtered = filtered.filter((t) => Boolean(t.dueDate && t.dueDate >= from));
          if (to) filtered = filtered.filter((t) => Boolean(t.dueDate && t.dueDate <= to));
        }

        const ordered =
          status === 'done'
            ? [...filtered].sort((a, b) => (b.doneAt ?? b.updatedAt) - (a.doneAt ?? a.updatedAt))
            : sortActiveTasks(filtered);

        return jsonResult({
          count: ordered.length,
          tasks: ordered.map((t) => formatTaskSummary(t, now))
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'list_pomo_sessions',
    {
      title: 'Listar sessões Pomo',
      description:
        'Lista as sessões de Pomodoro em um intervalo de datas e retorna um resumo (focos concluídos, tempo focado e interrompidas).',
      inputSchema: {
        from: DATE_KEY_SCHEMA.optional().describe('Data local inicial (inclusiva). Padrão: 7 dias atrás.'),
        to: DATE_KEY_SCHEMA.optional().describe('Data local final (inclusiva). Padrão: hoje.'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ from, to, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const toKey = to ?? toDateKey(now);
        const fromKey = from ?? toDateKey(addDays(now, -6));
        const all = await ctx.store.listPomoSessions();

        const filtered = all.filter((s) => {
          const dKey = toDateKey(new Date(s.startedAt));
          return dKey >= fromKey && dKey <= toKey;
        });

        let focusSessions = 0;
        let focusSeconds = 0;
        let interrupted = 0;
        for (const s of filtered) {
          if (!s.completed) interrupted++;
          if (s.kind === 'focus') {
            focusSeconds += s.actualSeconds;
            if (s.completed) focusSessions++;
          }
        }

        return jsonResult({
          from: fromKey,
          to: toKey,
          summary: {
            totalSessions: filtered.length,
            focusSessions,
            focusSeconds,
            focusFormatted: formatDuration(focusSeconds),
            interrupted
          },
          sessions: filtered
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // ---------- ESCRITA ----------

  server.registerTool(
    'create_habit',
    {
      title: 'Criar hábito',
      description:
        'Cria um novo hábito no MONO // HABITS a partir de pedido explícito do usuário. Valida os campos conforme as regras do Firestore e devolve o hábito criado.',
      inputSchema: {
        title: z.string().trim().min(1, 'Título obrigatório').max(120, 'Máximo 120 caracteres').describe('Nome do hábito.'),
        category: z.string().trim().min(1).max(60).optional().default('Geral').describe('Categoria do hábito (padrão: Geral).'),
        icon: z
          .enum(HABIT_ICON_KEYS)
          .optional()
          .default('target')
          .describe(`Chave válida de ícone do app: ${HABIT_ICON_KEYS.join(', ')}.`),
        kind: z
          .enum(['build', 'avoid'])
          .optional()
          .default('build')
          .describe('"build" = hábito a construir (padrão); "avoid" = hábito a evitar.'),
        frequency: z
          .array(z.number().int().min(0).max(6))
          .min(1, 'Escolha ao menos um dia da semana')
          .max(7)
          .optional()
          .default([0, 1, 2, 3, 4, 5, 6])
          .describe('Dias da semana (0 = Dom ... 6 = Sáb). Padrão: todos os dias.'),
        period: z
          .enum(['morning', 'afternoon', 'evening', 'any'])
          .optional()
          .default('any')
          .describe('Período do dia: morning, afternoon, evening ou any.'),
        amountGoal: z
          .object({
            type: z.enum(['count', 'minutes']),
            target: z.number().int().min(MIN_AMOUNT_TARGET).max(MAX_AMOUNT_TARGET),
            unit: z.string().trim().min(1).max(AMOUNT_UNIT_MAX).optional(),
            step: z.number().int().min(MIN_AMOUNT_STEP).max(MAX_AMOUNT_STEP).optional()
          })
          .optional()
          .describe('Meta diária opcional de quantidade ou tempo (incompatível com kind="avoid").'),
        reminderTime: TIME_KEY_SCHEMA.optional().describe('Horário opcional de lembrete (HH:MM 24h).'),
        description: z.string().trim().max(HABIT_DESCRIPTION_MAX).optional().describe('Descrição curta opcional (até 140 chars).'),
        hideTitle: z.boolean().optional().default(false).describe('Ocultar título no modo discreto.'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false
      }
    },
    async (input) => {
      try {
        const now = resolveNow({ today: input.today, timeZone: input.timeZone }, nowInstant());
        const uniqueFreq = [...new Set(input.frequency)].sort((a, b) => a - b);
        const habit = buildHabitRecord(
          {
            title: input.title,
            category: input.category,
            icon: input.icon,
            kind: input.kind,
            frequency: uniqueFreq,
            period: input.period,
            amountGoal: input.amountGoal,
            reminderTime: input.reminderTime,
            description: input.description,
            hideTitle: input.hideTitle
          },
          undefined,
          now
        );

        await ctx.store.saveHabit(habit);
        return jsonResult({
          created: true,
          habit: formatHabitSummary(habit, ctx.showHidden)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'check_in_habit',
    {
      title: 'Marcar hábito como feito',
      description:
        'Registra conclusão de um hábito na data informada (padrão: hoje). Para hábitos de quantidade/tempo, também completa o progresso até a meta. Não se aplica a hábitos "Evitar" (use undo_slip).',
      inputSchema: {
        habitId: z.string().min(1).max(100).describe('ID do hábito.'),
        date: DATE_KEY_SCHEMA.optional().describe('Data local YYYY-MM-DD (padrão: hoje).'),
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ habitId, date, timeZone }) => {
      try {
        const dateKey = resolveDateKey(date, { timeZone }, nowInstant());
        const habit = await ctx.store.getHabit(habitId);
        if (!habit) return errorResult(new Error(`Hábito não encontrado: "${habitId}".`));
        if (isAvoid(habit)) {
          return errorResult(new Error('Este é um hábito a evitar. Use "undo_slip" para limpar um escorregão.'));
        }

        if (habit.pomoGoal) {
          const sessions = await ctx.store.listPomoSessions();
          const lock = getGoalLock(habit, sessions, dateKey);
          if (lock) {
            return errorResult(
              new Error(`Meta do Pomo ainda não atingida para este hábito (${lock.label}).`)
            );
          }
        }

        const currentLog = await ctx.store.getLog(dateKey);
        const alreadyDone = currentLog.includes(habitId);
        if (!alreadyDone) {
          await ctx.store.saveLog(dateKey, [...currentLog, habitId]);
        }

        if (habit.amountGoal) {
          const dayProgress = await ctx.store.getDayProgress(dateKey);
          const currentVal = dayProgress[habitId] ?? 0;
          if (!isAmountComplete(habit, currentVal)) {
            const nextMap = setProgressValue(
              { [dateKey]: dayProgress },
              dateKey,
              habitId,
              habit.amountGoal.target,
              habit.amountGoal.target
            );
            await ctx.store.saveDayProgress(dateKey, nextMap[dateKey] ?? {});
          }
        }

        return jsonResult({
          habitId,
          title: maskTitle(habit, ctx.showHidden),
          date: dateKey,
          done: true,
          alreadyDone
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'uncheck_habit',
    {
      title: 'Desmarcar hábito',
      description:
        'Remove a conclusão de um hábito na data informada (padrão: hoje). Não se aplica a hábitos "Evitar" (use log_slip).',
      inputSchema: {
        habitId: z.string().min(1).max(100).describe('ID do hábito.'),
        date: DATE_KEY_SCHEMA.optional().describe('Data local YYYY-MM-DD (padrão: hoje).'),
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ habitId, date, timeZone }) => {
      try {
        const dateKey = resolveDateKey(date, { timeZone }, nowInstant());
        const habit = await ctx.store.getHabit(habitId);
        if (!habit) return errorResult(new Error(`Hábito não encontrado: "${habitId}".`));
        if (isAvoid(habit)) {
          return errorResult(new Error('Este é um hábito a evitar. Use "log_slip" para registrar um escorregão.'));
        }

        const currentLog = await ctx.store.getLog(dateKey);
        const wasDone = currentLog.includes(habitId);
        if (wasDone) {
          await ctx.store.saveLog(
            dateKey,
            currentLog.filter((id) => id !== habitId)
          );
        }

        return jsonResult({
          habitId,
          title: maskTitle(habit, ctx.showHidden),
          date: dateKey,
          done: false,
          wasDone
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'set_habit_progress',
    {
      title: 'Definir progresso de hábito',
      description:
        'Define o valor absoluto de progresso (quantidade ou minutos) de um hábito com meta diária na data informada, marcando ou desmarcando a conclusão automaticamente.',
      inputSchema: {
        habitId: z.string().min(1).max(100).describe('ID do hábito.'),
        value: z.number().finite().min(0).describe('Novo valor absoluto do progresso (0 para zerar).'),
        date: DATE_KEY_SCHEMA.optional().describe('Data local YYYY-MM-DD (padrão: hoje).'),
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ habitId, value, date, timeZone }) => {
      try {
        const dateKey = resolveDateKey(date, { timeZone }, nowInstant());
        const habit = await ctx.store.getHabit(habitId);
        if (!habit) return errorResult(new Error(`Hábito não encontrado: "${habitId}".`));
        if (!habit.amountGoal) {
          return errorResult(new Error('Este hábito não possui meta de quantidade ou tempo. Use "check_in_habit".'));
        }

        const dayProgress = await ctx.store.getDayProgress(dateKey);
        const nextProgressMap = setProgressValue(
          { [dateKey]: dayProgress },
          dateKey,
          habitId,
          value,
          habit.amountGoal.target
        );
        const nextDayValues = nextProgressMap[dateKey] ?? {};
        const nextValue = nextDayValues[habitId] ?? 0;

        await ctx.store.saveDayProgress(dateKey, nextDayValues);

        const currentLog = await ctx.store.getLog(dateKey);
        const wasDone = currentLog.includes(habitId);
        const transition = evaluateAmountCompletion(habit, nextValue, wasDone);
        let done = wasDone;

        if (transition === 'complete') {
          await ctx.store.saveLog(dateKey, [...currentLog, habitId]);
          done = true;
        } else if (transition === 'uncomplete') {
          await ctx.store.saveLog(
            dateKey,
            currentLog.filter((id) => id !== habitId)
          );
          done = false;
        }

        return jsonResult({
          habitId,
          title: maskTitle(habit, ctx.showHidden),
          date: dateKey,
          value: nextValue,
          target: habit.amountGoal.target,
          label: amountLabel(habit, nextValue, Boolean(habit.hideTitle) && !ctx.showHidden),
          done
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'add_habit_progress',
    {
      title: 'Somar progresso de hábito',
      description:
        'Incrementa (ou decrementa) o progresso de um hábito com meta de quantidade/tempo na data informada. Se delta for omitido, usa o passo padrão do hábito.',
      inputSchema: {
        habitId: z.string().min(1).max(100).describe('ID do hábito.'),
        delta: z
          .number()
          .finite()
          .optional()
          .describe('Quantidade a somar (pode ser negativa para reduzir). Padrão: passo do hábito.'),
        date: DATE_KEY_SCHEMA.optional().describe('Data local YYYY-MM-DD (padrão: hoje).'),
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false
      }
    },
    async ({ habitId, delta, date, timeZone }) => {
      try {
        const dateKey = resolveDateKey(date, { timeZone }, nowInstant());
        const habit = await ctx.store.getHabit(habitId);
        if (!habit) return errorResult(new Error(`Hábito não encontrado: "${habitId}".`));
        if (!habit.amountGoal) {
          return errorResult(new Error('Este hábito não possui meta de quantidade ou tempo. Use "check_in_habit".'));
        }

        const dayProgress = await ctx.store.getDayProgress(dateKey);
        const currentValue = dayProgress[habitId] ?? 0;
        const step = delta ?? getAmountStep(habit.amountGoal);
        const nextProgressMap = setProgressValue(
          { [dateKey]: dayProgress },
          dateKey,
          habitId,
          currentValue + step,
          habit.amountGoal.target
        );
        const nextDayValues = nextProgressMap[dateKey] ?? {};
        const nextValue = nextDayValues[habitId] ?? 0;

        await ctx.store.saveDayProgress(dateKey, nextDayValues);

        const currentLog = await ctx.store.getLog(dateKey);
        const wasDone = currentLog.includes(habitId);
        const transition = evaluateAmountCompletion(habit, nextValue, wasDone);
        let done = wasDone;

        if (transition === 'complete') {
          await ctx.store.saveLog(dateKey, [...currentLog, habitId]);
          done = true;
        } else if (transition === 'uncomplete') {
          await ctx.store.saveLog(
            dateKey,
            currentLog.filter((id) => id !== habitId)
          );
          done = false;
        }

        return jsonResult({
          habitId,
          title: maskTitle(habit, ctx.showHidden),
          date: dateKey,
          previousValue: currentValue,
          delta: step,
          value: nextValue,
          target: habit.amountGoal.target,
          label: amountLabel(habit, nextValue, Boolean(habit.hideTitle) && !ctx.showHidden),
          done
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'log_slip',
    {
      title: 'Registrar escorregão',
      description: 'Registra um escorregão em um hábito "Evitar" na data informada (padrão: hoje).',
      inputSchema: {
        habitId: z.string().min(1).max(100).describe('ID do hábito a evitar.'),
        date: DATE_KEY_SCHEMA.optional().describe('Data local YYYY-MM-DD (padrão: hoje).'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ habitId, date, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const dateKey = date ?? toDateKey(now);
        const habit = await ctx.store.getHabit(habitId);
        if (!habit) return errorResult(new Error(`Hábito não encontrado: "${habitId}".`));
        if (!canSlipOn(habit, dateKey, now)) {
          return errorResult(
            new Error('Não é possível registrar escorregão para este hábito nessa data (precisa ser um hábito "Evitar" agendado e não futuro).')
          );
        }

        const currentSlips = await ctx.store.getDayList('slips', dateKey);
        const nextMap = addSlip({ [dateKey]: currentSlips }, dateKey, habitId);
        await ctx.store.saveDayList('slips', dateKey, nextMap[dateKey] ?? []);

        return jsonResult({
          habitId,
          title: maskTitle(habit, ctx.showHidden),
          date: dateKey,
          slipped: true
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'undo_slip',
    {
      title: 'Desfazer escorregão',
      description: 'Remove o registro de escorregão de um hábito "Evitar" na data informada (padrão: hoje).',
      inputSchema: {
        habitId: z.string().min(1).max(100).describe('ID do hábito a evitar.'),
        date: DATE_KEY_SCHEMA.optional().describe('Data local YYYY-MM-DD (padrão: hoje).'),
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ habitId, date, timeZone }) => {
      try {
        const dateKey = resolveDateKey(date, { timeZone }, nowInstant());
        const habit = await ctx.store.getHabit(habitId);
        if (!habit) return errorResult(new Error(`Hábito não encontrado: "${habitId}".`));
        if (!isAvoid(habit)) {
          return errorResult(new Error('Este hábito não é do tipo "Evitar". Use "check_in_habit" ou "uncheck_habit".'));
        }

        const currentSlips = await ctx.store.getDayList('slips', dateKey);
        const nextMap = removeSlip({ [dateKey]: currentSlips }, dateKey, habitId);
        await ctx.store.saveDayList('slips', dateKey, nextMap[dateKey] ?? []);

        return jsonResult({
          habitId,
          title: maskTitle(habit, ctx.showHidden),
          date: dateKey,
          slipped: false
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'create_task',
    {
      title: 'Criar tarefa',
      description:
        'Cria uma nova tarefa. Aceita `quick_text` em linguagem natural usando o mesmo parser da captura rápida do app (ex.: "ligar para o banco amanhã 19h 2p") ou campos estruturados (`title`, `dueDate`, `dueTime`, `estimatedPomos`, `notes`).',
      inputSchema: {
        quick_text: z
          .string()
          .trim()
          .min(1)
          .max(250)
          .optional()
          .describe('Texto em linguagem natural (ex.: "revisar PR amanhã 19h 2p").'),
        title: z.string().trim().min(1).max(MAX_TASK_TITLE_LENGTH).optional().describe('Título da tarefa.'),
        dueDate: DATE_KEY_SCHEMA.optional().describe('Data de vencimento (YYYY-MM-DD).'),
        dueTime: TIME_KEY_SCHEMA.optional().describe('Horário de vencimento (HH:MM, requer dueDate).'),
        estimatedPomos: z
          .number()
          .int()
          .min(MIN_TASK_POMOS)
          .max(MAX_TASK_POMOS)
          .optional()
          .describe('Estimativa de pomos (1 a 12, padrão 2).'),
        notes: z.string().trim().max(MAX_TASK_NOTES_LENGTH).optional().describe('Notas opcionais (até 1000 chars).'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false
      }
    },
    async (input) => {
      try {
        const now = resolveNow({ today: input.today, timeZone: input.timeZone }, nowInstant());
        const parsed = input.quick_text ? parseQuickTask(input.quick_text, now) : null;

        const title = (input.title ?? parsed?.title ?? '').trim();
        if (!title) {
          return errorResult(new Error('Informe `title` ou `quick_text` para criar a tarefa.'));
        }

        const dueDate = input.dueDate ?? parsed?.dueDate;
        const dueTime = dueDate ? (input.dueTime ?? parsed?.dueTime) : undefined;
        const estimatedPomos = input.estimatedPomos ?? parsed?.estimatedPomos ?? DEFAULT_TASK_POMOS;

        const existingTasks = await ctx.store.listAllTasks();
        const task = createPomoTask({
          title,
          estimatedPomos,
          notes: input.notes,
          dueDate,
          dueTime,
          order: nextTaskOrder(existingTasks)
        });

        await ctx.store.saveTask(task);
        return jsonResult({
          created: true,
          ...(parsed ? { quickParseMatches: parsed.matches } : {}),
          task: formatTaskSummary(task, now)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'update_task',
    {
      title: 'Atualizar tarefa',
      description:
        'Atualiza campos de uma tarefa existente (título, notas, data, hora, estimativa de pomos), atualizando `updatedAt` para merge last-writer-wins.',
      inputSchema: {
        taskId: z.string().min(1).max(100).describe('ID da tarefa.'),
        title: z.string().trim().min(1).max(MAX_TASK_TITLE_LENGTH).optional(),
        notes: z.string().max(MAX_TASK_NOTES_LENGTH).nullable().optional().describe('Notas (null ou "" limpa).'),
        dueDate: DATE_KEY_SCHEMA.nullable().optional().describe('Data YYYY-MM-DD (null remove prazo e hora).'),
        dueTime: TIME_KEY_SCHEMA.nullable().optional().describe('Horário HH:MM (null remove horário).'),
        estimatedPomos: z.number().int().min(MIN_TASK_POMOS).max(MAX_TASK_POMOS).optional(),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async (input) => {
      try {
        const now = resolveNow({ today: input.today, timeZone: input.timeZone }, nowInstant());
        const existing = await ctx.store.getTask(input.taskId);
        if (!existing || existing.deleted) {
          return errorResult(new Error(`Tarefa não encontrada: "${input.taskId}".`));
        }

        const updates: Parameters<typeof applyTaskUpdate>[1] = {};
        if (input.title !== undefined) updates.title = input.title;
        if (input.notes !== undefined) updates.notes = input.notes ?? '';
        if ('dueDate' in input && input.dueDate !== undefined) {
          updates.dueDate = input.dueDate ?? undefined;
        }
        if ('dueTime' in input && input.dueTime !== undefined) {
          updates.dueTime = input.dueTime ?? undefined;
        }
        if (input.estimatedPomos !== undefined) updates.estimatedPomos = input.estimatedPomos;

        const updated = applyTaskUpdate(existing, updates, Date.now());
        await ctx.store.saveTask(updated);

        return jsonResult({
          updated: true,
          task: formatTaskSummary(updated, now)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'complete_task',
    {
      title: 'Concluir tarefa',
      description: 'Marca uma tarefa como concluída, preenchendo `doneAt` e atualizando `updatedAt`.',
      inputSchema: {
        taskId: z.string().min(1).max(100).describe('ID da tarefa.'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ taskId, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const existing = await ctx.store.getTask(taskId);
        if (!existing || existing.deleted) {
          return errorResult(new Error(`Tarefa não encontrada: "${taskId}".`));
        }
        const updated = existing.done ? existing : setTaskDone(existing, true, Date.now());
        if (!existing.done) await ctx.store.saveTask(updated);

        return jsonResult({
          task: formatTaskSummary(updated, now)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'reopen_task',
    {
      title: 'Reabrir tarefa',
      description: 'Reabre uma tarefa concluída, removendo `doneAt` e atualizando `updatedAt`.',
      inputSchema: {
        taskId: z.string().min(1).max(100).describe('ID da tarefa.'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ taskId, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const existing = await ctx.store.getTask(taskId);
        if (!existing || existing.deleted) {
          return errorResult(new Error(`Tarefa não encontrada: "${taskId}".`));
        }
        const updated = !existing.done ? existing : setTaskDone(existing, false, Date.now());
        if (existing.done) await ctx.store.saveTask(updated);

        return jsonResult({
          task: formatTaskSummary(updated, now)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'delete_task',
    {
      title: 'Excluir tarefa',
      description:
        'Exclui uma tarefa usando tombstone (`deleted: true` e `updatedAt` atualizado), como o app faz, para que a sincronização com o Google Tasks propague a remoção.',
      inputSchema: {
        taskId: z.string().min(1).max(100).describe('ID da tarefa.')
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true
      }
    },
    async ({ taskId }) => {
      try {
        const existing = await ctx.store.getTask(taskId);
        if (!existing) {
          return errorResult(new Error(`Tarefa não encontrada: "${taskId}".`));
        }
        const tombstone = markTaskDeleted(existing, Date.now());
        await ctx.store.saveTask(tombstone);
        return jsonResult({
          deleted: true,
          taskId,
          updatedAt: tombstone.updatedAt
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'replan_tasks',
    {
      title: 'Replanejar tarefas',
      description:
        'Move tarefas atrasadas para hoje, amanhã ou sem data (mesma regra do app, removendo horário ao mudar o dia e atualizando updatedAt). Opcionalmente aplica dia de graça em hábitos elegíveis perdidos ontem.',
      inputSchema: {
        destination: z
          .enum(['today', 'tomorrow', 'none'])
          .optional()
          .default('today')
          .describe('Destino padrão para tarefas atrasadas: today (padrão), tomorrow ou none.'),
        taskIds: z
          .array(z.string().min(1).max(100))
          .optional()
          .describe('Lista opcional de IDs de tarefas a mover. Se omitido, move todas as atrasadas.'),
        graceHabitIds: z
          .array(z.string().min(1).max(100))
          .optional()
          .describe('IDs opcionais de hábitos perdidos ontem nos quais aplicar dia de graça.'),
        gracesPerMonth: z
          .union([z.literal(0), z.literal(1), z.literal(2)])
          .optional()
          .default(2)
          .describe('Cota mensal de dias de graça por hábito (padrão: 2).'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ destination, taskIds, graceHabitIds, gracesPerMonth, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();
        const visibleTasks = snap.tasks.filter((t) => !t.deleted);

        const plan = buildReplanPlan({
          now,
          tasks: visibleTasks,
          habits: snap.habits,
          logs: snap.logs,
          graces: snap.graces,
          slips: snap.slips,
          gracesPerMonth
        });

        const selectedIds = taskIds
          ? new Set(taskIds)
          : new Set(plan.overdueTasks.map((t) => t.id));

        const moves = visibleTasks
          .filter((t) => selectedIds.has(t.id))
          .map((t) => ({ taskId: t.id, to: destination as ReplanDestination }));

        const updatedTasks = applyTaskMoves(visibleTasks, moves, now);
        const byIdBefore = new Map(visibleTasks.map((t) => [t.id, t]));
        const changedTasks = updatedTasks.filter((t) => t !== byIdBefore.get(t.id));

        await Promise.all(changedTasks.map((t) => ctx.store.saveTask(t)));

        const appliedGraces: Array<{ habitId: string; dateKey: string }> = [];
        const skippedGraces: Array<{ habitId: string; reason: string }> = [];

        if (graceHabitIds && graceHabitIds.length > 0) {
          const yesterdayKey = toDateKey(addDays(now, -1));
          let gracesState = snap.graces;

          for (const habitId of new Set(graceHabitIds)) {
            const habit = snap.habits.find((h) => h.id === habitId);
            if (!habit) {
              skippedGraces.push({ habitId, reason: 'Hábito não encontrado.' });
              continue;
            }
            const block = getGraceBlock({
              habit,
              dateKey: yesterdayKey,
              today: now,
              logs: snap.logs,
              graces: gracesState,
              perMonth: gracesPerMonth
            });
            if (block) {
              skippedGraces.push({ habitId, reason: GRACE_BLOCK_MESSAGE[block] });
              continue;
            }
            gracesState = addGrace(gracesState, yesterdayKey, habitId);
            await ctx.store.saveDayList('graces', yesterdayKey, gracesState[yesterdayKey] ?? []);
            appliedGraces.push({ habitId, dateKey: yesterdayKey });
          }
        }

        return jsonResult({
          destination,
          movedCount: changedTasks.length,
          movedTasks: changedTasks.map((t) => formatTaskSummary(t, now)),
          appliedGraces,
          skippedGraces
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // ---------- METAS ----------

  server.registerTool(
    'list_goals',
    {
      title: 'Listar metas',
      description:
        'Lista metas com progresso, percentual, ritmo, prazo restante e grupo (active, done, ended, archived) calculados com as mesmas regras do app. Respeita o modo discreto para metas ligadas a hábitos ocultos.',
      inputSchema: {
        includeArchived: z
          .boolean()
          .optional()
          .default(false)
          .describe('Incluir metas arquivadas (padrão: false).'),
        group: GOAL_GROUP_SCHEMA.optional().describe('Filtrar por grupo calculado: active, done, ended ou archived.'),
        habitId: z.string().min(1).max(GOAL_ID_MAX).optional().describe('Filtrar metas ligadas a um hábito específico.'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ includeArchived, group, habitId, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();

        let items = snap.goals.map((g) => formatGoalSummary(g, snap, now, ctx.showHidden));
        if (habitId) {
          items = items.filter((g) => g.habitId === habitId);
        }
        if (group) {
          items = items.filter((g) => g.progress.group === group);
        } else if (!includeArchived) {
          items = items.filter((g) => !g.archived);
        }

        return jsonResult({ count: items.length, goals: items });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'get_goal',
    {
      title: 'Detalhes de uma meta',
      description:
        'Retorna os detalhes de uma meta pelo ID com progresso, percentual, ritmo e prazo calculados. Respeita o modo discreto para metas ligadas a hábitos ocultos.',
      inputSchema: {
        goalId: z.string().min(1).max(GOAL_ID_MAX).describe('ID da meta.'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ goalId, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();
        const goal = snap.goals.find((g) => g.id === goalId);
        if (!goal) {
          return errorResult(new Error(`Meta não encontrada: "${goalId}".`));
        }
        return jsonResult({ goal: formatGoalSummary(goal, snap, now, ctx.showHidden) });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'create_goal',
    {
      title: 'Criar meta',
      description:
        'Cria uma meta de longo prazo (manual, habit-days, habit-amount ou intention). Valida o hábito ligado e a compatibilidade com o tipo da meta.',
      inputSchema: {
        title: z.string().trim().min(1).max(GOAL_TITLE_MAX).describe('Título da meta (1 a 120 caracteres).'),
        kind: GOAL_KIND_SCHEMA.describe('Tipo: manual, habit-days, habit-amount ou intention.'),
        startDate: DATE_KEY_SCHEMA.describe('Data inicial YYYY-MM-DD (<= endDate).'),
        endDate: DATE_KEY_SCHEMA.describe('Data final YYYY-MM-DD (>= startDate).'),
        target: z
          .number()
          .int()
          .min(MIN_GOAL_TARGET)
          .max(MAX_GOAL_TARGET)
          .optional()
          .describe('Alvo inteiro (1 a 100000). Obrigatório para manual, habit-days e habit-amount.'),
        current: z
          .number()
          .int()
          .min(MIN_GOAL_CURRENT)
          .max(MAX_GOAL_CURRENT)
          .optional()
          .describe('Progresso inicial (0 a 1000000). Usado apenas em metas manual.'),
        unit: z.string().trim().max(GOAL_UNIT_MAX).optional().describe('Unidade opcional (ex.: "livros"). Apenas manual.'),
        cadence: GOAL_CADENCE_SCHEMA.optional().describe('Cadência para metas automáticas: total (padrão) ou week.'),
        habitId: z
          .string()
          .trim()
          .min(1)
          .max(GOAL_ID_MAX)
          .optional()
          .describe('ID do hábito ligado (obrigatório em habit-days e habit-amount; opcional nos demais).'),
        note: z.string().trim().max(GOAL_NOTE_MAX).optional().describe('Nota opcional (até 280 caracteres).'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false
      }
    },
    async (input) => {
      try {
        const now = resolveNow({ today: input.today, timeZone: input.timeZone }, nowInstant());
        if (input.startDate > input.endDate) {
          return errorResult(new Error('A data de início deve ser anterior ou igual à data de término.'));
        }
        if (input.kind !== 'intention' && input.target === undefined) {
          return errorResult(
            new Error(`Informe \`target\` (entre ${MIN_GOAL_TARGET} e ${MAX_GOAL_TARGET}) para metas do tipo "${input.kind}".`)
          );
        }

        const snap = await ctx.store.loadSnapshot();
        const habitCheck = validateGoalHabit(input.kind as GoalKind, input.habitId, snap.habits);
        if (habitCheck.error) {
          return errorResult(new Error(habitCheck.error));
        }

        const ts = Date.now();
        const normalized = normalizeGoal({
          id: newGoalId(),
          title: input.title,
          note: input.note,
          habitId: input.habitId,
          kind: input.kind,
          target: input.kind === 'intention' ? undefined : input.target,
          unit: input.kind === 'manual' ? input.unit : undefined,
          cadence: isAutomaticGoal({ kind: input.kind }) ? (input.cadence ?? 'total') : undefined,
          current: input.kind === 'manual' ? (input.current ?? 0) : undefined,
          startDate: input.startDate,
          endDate: input.endDate,
          createdAt: ts,
          updatedAt: ts
        });

        if (!normalized) {
          return errorResult(new Error('Dados inválidos para criar a meta. Verifique título, tipo, alvo e datas.'));
        }

        if (normalized.kind === 'manual' && (normalized.current ?? 0) >= (normalized.target ?? 1)) {
          normalized.doneAt = ts;
        }

        await ctx.store.saveGoal(normalized);
        return jsonResult({
          created: true,
          goal: formatGoalSummary(normalized, snap, now, ctx.showHidden)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'update_goal',
    {
      title: 'Atualizar meta',
      description:
        'Atualiza campos de uma meta existente preservando `createdAt`, garantindo `updatedAt` maior que o anterior e validando o hábito ligado. Nunca apaga a meta.',
      inputSchema: {
        goalId: z.string().min(1).max(GOAL_ID_MAX).describe('ID da meta.'),
        title: z.string().trim().min(1).max(GOAL_TITLE_MAX).optional(),
        note: z.string().max(GOAL_NOTE_MAX).nullable().optional().describe('Nota (null ou "" remove).'),
        kind: GOAL_KIND_SCHEMA.optional().describe('Novo tipo de meta (limpa doneAt ao trocar o tipo).'),
        habitId: z
          .string()
          .trim()
          .max(GOAL_ID_MAX)
          .nullable()
          .optional()
          .describe('ID do hábito ligado (null ou "" desvincula em metas manual/intention).'),
        target: z.number().int().min(MIN_GOAL_TARGET).max(MAX_GOAL_TARGET).optional(),
        unit: z.string().max(GOAL_UNIT_MAX).nullable().optional().describe('Unidade (null ou "" remove; apenas manual).'),
        cadence: GOAL_CADENCE_SCHEMA.optional().describe('Cadência para metas automáticas: total ou week.'),
        startDate: DATE_KEY_SCHEMA.optional(),
        endDate: DATE_KEY_SCHEMA.optional(),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async (input) => {
      try {
        const now = resolveNow({ today: input.today, timeZone: input.timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();
        const existing = snap.goals.find((g) => g.id === input.goalId);
        if (!existing) {
          return errorResult(new Error(`Meta não encontrada: "${input.goalId}".`));
        }

        const nextKind: GoalKind = (input.kind ?? existing.kind) as GoalKind;
        const nextHabitId =
          'habitId' in input && input.habitId !== undefined
            ? input.habitId?.trim() || undefined
            : existing.habitId;

        const habitCheck = validateGoalHabit(nextKind, nextHabitId, snap.habits);
        if (habitCheck.error) {
          return errorResult(new Error(habitCheck.error));
        }

        const nextStartDate = input.startDate ?? existing.startDate;
        const nextEndDate = input.endDate ?? existing.endDate;
        if (nextStartDate > nextEndDate) {
          return errorResult(new Error('A data de início deve ser anterior ou igual à data de término.'));
        }

        const ts = nextUpdatedAt(existing.updatedAt);
        const candidate: Record<string, unknown> = {
          ...existing,
          id: existing.id,
          kind: nextKind,
          startDate: nextStartDate,
          endDate: nextEndDate,
          createdAt: existing.createdAt,
          updatedAt: ts
        };

        if (input.title !== undefined) candidate.title = input.title;
        if ('note' in input && input.note !== undefined) {
          const cleanNote = (input.note ?? '').trim();
          if (cleanNote) candidate.note = cleanNote;
          else delete candidate.note;
        }
        if (nextHabitId) candidate.habitId = nextHabitId;
        else delete candidate.habitId;

        if (input.target !== undefined) candidate.target = input.target;
        if ('unit' in input && input.unit !== undefined) {
          const cleanUnit = (input.unit ?? '').trim();
          if (cleanUnit) candidate.unit = cleanUnit;
          else delete candidate.unit;
        }
        if (input.cadence !== undefined) candidate.cadence = input.cadence as GoalCadence;

        if (nextKind === 'intention') {
          delete candidate.target;
          delete candidate.unit;
          delete candidate.cadence;
          delete candidate.current;
        } else if (nextKind === 'manual') {
          delete candidate.cadence;
          if (candidate.current === undefined) candidate.current = 0;
        } else {
          delete candidate.unit;
          delete candidate.current;
          if (candidate.cadence === undefined) candidate.cadence = 'total';
        }

        if (nextKind !== existing.kind) {
          delete candidate.doneAt;
        }

        const normalized = normalizeGoal(candidate);
        if (!normalized) {
          return errorResult(
            new Error('Não foi possível atualizar a meta com esses dados. Verifique título, alvo (obrigatório fora de intention) e datas.')
          );
        }

        if (normalized.kind === 'manual') {
          const cur = normalized.current ?? 0;
          const tgt = normalized.target ?? 1;
          if (cur >= tgt) {
            normalized.doneAt = normalized.doneAt ?? ts;
          } else {
            delete normalized.doneAt;
          }
        }

        await ctx.store.saveGoal(normalized);
        return jsonResult({
          updated: true,
          goal: formatGoalSummary(normalized, snap, now, ctx.showHidden)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'set_goal_progress',
    {
      title: 'Definir progresso de meta',
      description:
        'Atualiza o progresso de uma meta manual (`current`, ajustando `doneAt` automaticamente ao atingir/ficar abaixo do alvo) ou marca/reabre uma intenção ou meta manual (`done: true | false`). Metas automáticas (habit-days/habit-amount) não aceitam ajuste manual.',
      inputSchema: {
        goalId: z.string().min(1).max(GOAL_ID_MAX).describe('ID da meta.'),
        current: z
          .number()
          .int()
          .min(MIN_GOAL_CURRENT)
          .max(MAX_GOAL_CURRENT)
          .optional()
          .describe('Novo valor atual (0 a 1000000). Apenas para metas do tipo "manual".'),
        done: z
          .boolean()
          .optional()
          .describe('true marca como alcançada (preenche doneAt); false reabre (remove doneAt).'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ goalId, current, done, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();
        const existing = snap.goals.find((g) => g.id === goalId);
        if (!existing) {
          return errorResult(new Error(`Meta não encontrada: "${goalId}".`));
        }

        if (isAutomaticGoal(existing)) {
          return errorResult(
            new Error(
              `Metas do tipo "${existing.kind}" são calculadas automaticamente pelo hábito ligado. Registre progresso ou check-in no hábito correspondente.`
            )
          );
        }

        if (existing.kind === 'intention') {
          if (current !== undefined) {
            return errorResult(
              new Error('Metas do tipo "intention" não têm contador numérico. Informe `done: true` para marcar ou `done: false` para reabrir.')
            );
          }
          if (done === undefined) {
            return errorResult(new Error('Informe `done: true` para marcar a intenção como alcançada ou `done: false` para reabrir.'));
          }
          const ts = nextUpdatedAt(existing.updatedAt);
          const updated: Goal = {
            ...existing,
            updatedAt: ts
          };
          if (done) {
            updated.doneAt = existing.doneAt ?? ts;
          } else {
            delete updated.doneAt;
          }
          await ctx.store.saveGoal(updated);
          return jsonResult({
            updated: true,
            goal: formatGoalSummary(updated, snap, now, ctx.showHidden)
          });
        }

        // manual
        if (current === undefined && done === undefined) {
          return errorResult(new Error('Informe `current` (novo valor) e/ou `done` (true/false) para atualizar a meta manual.'));
        }

        const ts = nextUpdatedAt(existing.updatedAt);
        const nextCurrent = current !== undefined ? current : (existing.current ?? 0);
        const target = existing.target ?? 1;
        const updated: Goal = {
          ...existing,
          current: nextCurrent,
          updatedAt: ts
        };

        if (done !== undefined) {
          if (done) updated.doneAt = existing.doneAt ?? ts;
          else delete updated.doneAt;
        } else if (nextCurrent >= target) {
          updated.doneAt = existing.doneAt ?? ts;
        } else {
          delete updated.doneAt;
        }

        await ctx.store.saveGoal(updated);
        return jsonResult({
          updated: true,
          goal: formatGoalSummary(updated, snap, now, ctx.showHidden)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'archive_goal',
    {
      title: 'Arquivar meta',
      description: 'Arquiva uma meta (`archived: true`), preservando histórico e `createdAt`. Não há exclusão permanente no MCP.',
      inputSchema: {
        goalId: z.string().min(1).max(GOAL_ID_MAX).describe('ID da meta.'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ goalId, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();
        const existing = snap.goals.find((g) => g.id === goalId);
        if (!existing) {
          return errorResult(new Error(`Meta não encontrada: "${goalId}".`));
        }

        const updated: Goal = existing.archived
          ? existing
          : { ...existing, archived: true, updatedAt: nextUpdatedAt(existing.updatedAt) };
        if (!existing.archived) {
          await ctx.store.saveGoal(updated);
        }

        return jsonResult({
          archived: true,
          goal: formatGoalSummary(updated, snap, now, ctx.showHidden)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'restore_goal',
    {
      title: 'Restaurar meta',
      description: 'Restaura uma meta arquivada (remove o campo `archived` e atualiza `updatedAt`), preservando `createdAt`.',
      inputSchema: {
        goalId: z.string().min(1).max(GOAL_ID_MAX).describe('ID da meta.'),
        today: TODAY_SCHEMA,
        timeZone: TIMEZONE_SCHEMA
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true
      }
    },
    async ({ goalId, today, timeZone }) => {
      try {
        const now = resolveNow({ today, timeZone }, nowInstant());
        const snap = await ctx.store.loadSnapshot();
        const existing = snap.goals.find((g) => g.id === goalId);
        if (!existing) {
          return errorResult(new Error(`Meta não encontrada: "${goalId}".`));
        }

        let updated: Goal = existing;
        if (existing.archived) {
          const { archived: _removed, ...rest } = existing;
          updated = { ...rest, updatedAt: nextUpdatedAt(existing.updatedAt) };
          await ctx.store.saveGoal(updated);
        }

        return jsonResult({
          archived: false,
          goal: formatGoalSummary(updated, snap, now, ctx.showHidden)
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );
}
