import { type Habit } from '@/types/habit';
import { useHabits } from '@/context/HabitsContext';
import { useDiscreet, useSettings } from '@/context/SettingsContext';
import { getGoalLock, goalProgress } from '@/lib/pomoGoals';
import {
  MAX_PROGRESS_MULTIPLIER,
  amountLabel,
  amountProgressRatio,
  getAmountStep,
  getProgress
} from '@/lib/amountGoals';
import { getGraceBlock, graceRemaining, isGraced, monthKeyOf } from '@/lib/graces';
import { isWeeklyOn, weekStartKey, weekStatus } from '@/lib/weekly';
import { DAYS_SHORT, parseDateKey, toDateKey } from '@/lib/dateUtils';
import { avoidDayStatus, canSlipOn, isSlipped } from '@/lib/avoid';
import { calculateStreak, calculateBestStreak } from '@/lib/analytics';
import { hideTitleButtonLabel } from '@/lib/discreet';
import { highestMilestone } from '@/lib/milestones';

/** Formata a frequência fixa do hábito em português */
export function formatFrequency(freq: number[]): string {
  if (!freq || freq.length === 0) return 'Nenhum dia';
  if (freq.length === 7) return 'Todos os dias';
  if (freq.length === 5 && [1, 2, 3, 4, 5].every((d) => freq.includes(d))) return 'Dias úteis (Seg-Sex)';
  if (freq.length === 2 && [0, 6].every((d) => freq.includes(d))) return 'Fins de semana';
  return freq.map((d) => DAYS_SHORT[d]).join(', ');
}

/**
 * Estado e ações diárias de um hábito no dia selecionado (`selectedDateKey`).
 * Compartilhado entre `HabitItem` e `HabitDetailModal` para manter regras e privacidade idênticas.
 */
export function useHabitDayState(habit: Habit, isCompletedProp?: boolean) {
  const {
    logs,
    progress: amountProgressMap,
    graces,
    slips,
    pomoSessions,
    selectedDateKey,
    incrementAmount,
    setAmount,
    applyGrace,
    undoGrace,
    markSlip,
    undoSlip
  } = useHabits();
  const { settings } = useSettings();
  const { active: discreet, isHidden } = useDiscreet();

  const hidden = isHidden(habit);
  const eyeLabel = hideTitleButtonLabel(habit, discreet);
  const label = hidden ? 'Hábito oculto' : habit.title;

  const avoid = habit.kind === 'avoid';
  const rawCompleted =
    isCompletedProp !== undefined
      ? isCompletedProp
      : (logs[selectedDateKey] || []).includes(habit.id);
  const isCompleted = avoid ? false : rawCompleted;

  const lock = isCompleted ? null : getGoalLock(habit, pomoSessions, selectedDateKey);

  const now = new Date();
  const isToday = selectedDateKey === toDateKey(now);
  const selectedDate = parseDateKey(selectedDateKey);

  const streak = calculateStreak(habit, logs, now, graces, slips);
  const bestStreak = calculateBestStreak(habit, logs, now, graces, slips);
  const milestone = highestMilestone(bestStreak);

  const slippedHere = avoid && isSlipped(slips, selectedDateKey, habit.id);
  const canSlip = avoid && canSlipOn(habit, selectedDateKey, now);
  const avoidStatus = avoid ? avoidDayStatus(habit, selectedDateKey, now, slips) : null;
  const avoidText =
    avoidStatus === 'slipped'
      ? isToday
        ? 'Escorregou hoje · amanhã recomeça'
        : 'Escorregou neste dia'
      : avoidStatus === 'in-progress'
      ? `Limpo há ${streak} ${streak === 1 ? 'dia' : 'dias'}`
      : avoidStatus === 'clean'
      ? 'Dia limpo'
      : avoidStatus === 'future'
      ? 'Ainda não aconteceu'
      : 'Fora da agenda';

  const perMonth = settings.graceDaysPerMonth;
  const graced = !isCompleted && isGraced(graces, selectedDateKey, habit.id);
  const graceBlock = getGraceBlock({
    habit,
    dateKey: selectedDateKey,
    today: now,
    logs,
    graces,
    perMonth
  });
  const graceLeft = graceRemaining(habit.id, monthKeyOf(selectedDateKey), graces, perMonth);
  const showGraceAction = !isCompleted && !graced && bestStreak > 0 && graceBlock === null;
  const showNoGrace = !isCompleted && !graced && bestStreak > 0 && graceBlock === 'no-quota';

  const isRecord = streak > 0 && streak === bestStreak;
  const isBroken = streak === 0 && bestStreak > 0;

  const weeklyHabit = isWeeklyOn(habit, now);
  const unit = weeklyHabit ? (streak === 1 ? 'semana' : 'semanas') : streak === 1 ? 'dia' : 'dias';
  const bestUnit = weeklyHabit ? (bestStreak === 1 ? 'semana' : 'semanas') : bestStreak === 1 ? 'dia' : 'dias';
  const week = isWeeklyOn(habit, selectedDate) ? weekStatus(habit, weekStartKey(selectedDate), logs, graces) : null;
  const isCurrentWeek = weekStartKey(selectedDate) === weekStartKey(now);
  const weekDone = Boolean(week?.met) && !isCompleted;

  const progress = habit.pomoGoal ? goalProgress(habit.pomoGoal, habit.id, pomoSessions, selectedDateKey) : null;

  const amountGoal = !avoid ? habit.amountGoal : undefined;
  const amountValue = amountGoal ? getProgress(amountProgressMap, selectedDateKey, habit.id) : 0;
  const amountStep = amountGoal ? getAmountStep(amountGoal) : 1;
  const amountMax = amountGoal ? amountGoal.target * MAX_PROGRESS_MULTIPLIER : 0;
  const amountRatio = amountGoal ? amountProgressRatio(habit, amountValue) : 0;
  const amountText = amountGoal ? amountLabel(habit, amountValue, hidden) : '';
  const fillRatio = isCompleted ? 1 : amountRatio;
  const isPartial = Boolean(amountGoal) && !isCompleted && amountRatio > 0;

  const handleAmountDelta = (delta: number) => {
    if (settings.vibration && typeof navigator !== 'undefined') {
      navigator.vibrate?.(15);
    }
    void incrementAmount(habit.id, selectedDateKey, delta);
  };

  const vibrateToggle = () => {
    if (!lock && settings.vibration && typeof navigator !== 'undefined') {
      navigator.vibrate?.(15);
    }
  };

  return {
    now,
    selectedDate,
    selectedDateKey,
    isToday,
    hidden,
    discreet,
    eyeLabel,
    label,
    avoid,
    isCompleted,
    lock,
    streak,
    bestStreak,
    milestone,
    slippedHere,
    canSlip,
    avoidStatus,
    avoidText,
    perMonth,
    graced,
    graceLeft,
    showGraceAction,
    showNoGrace,
    isRecord,
    isBroken,
    weeklyHabit,
    unit,
    bestUnit,
    week,
    isCurrentWeek,
    weekDone,
    progress,
    amountGoal,
    amountValue,
    amountStep,
    amountMax,
    amountRatio,
    amountText,
    fillRatio,
    isPartial,
    handleAmountDelta,
    vibrateToggle,
    setAmount,
    applyGrace,
    undoGrace,
    markSlip,
    undoSlip
  };
}
