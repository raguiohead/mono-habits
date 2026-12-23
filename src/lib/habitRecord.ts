import { type Habit } from '@/types/habit';
import { normalizeAmountGoal } from './amountGoals';
import { normalizeKind } from './avoid';
import { sanitizeHabitCover } from './covers';
import { sanitizeHabitDescription } from './habitDescription';
import { normalizeReminderTime } from './habitReminders';
import { newHabitId } from './ids';
import { normalizePeriod } from './periods';
import { normalizePomoGoal } from './pomoGoals';
import { applyWeeklyTargetChange } from './weekly';

export type HabitDraftInput = Omit<Habit, 'id' | 'createdAt'> & {
  id?: string;
  createdAt?: number;
};

/**
 * Monta e normaliza um documento `Habit` pronto para gravação no localStorage e no Firestore
 * (sem campos com valor `undefined`, pois o Firestore os rejeita).
 *
 * Regras de negócio preservadas:
 * - Hábitos a evitar (`kind: 'avoid'`) não têm `pomoGoal`, `amountGoal`, `reminderTime` nem meta semanal.
 * - `pomoGoal` e `amountGoal` são mutuamente exclusivos (`pomoGoal` tem prioridade se ambos vierem).
 * - `period` é sempre gravado normalizado ('morning' | 'afternoon' | 'evening' | 'any').
 * - `kind: 'build'` fica omitido (padrão em dados legados).
 * - `frequency` é ordenada de forma estável.
 */
export function buildHabitRecord(
  habitData: HabitDraftInput,
  existingHabit?: Habit,
  now: Date = new Date()
): Habit {
  const id = habitData.id || newHabitId();
  const kind = normalizeKind(habitData.kind);
  const pomoGoal = kind !== 'avoid' ? normalizePomoGoal(habitData.pomoGoal) : undefined;
  const amountGoal = kind !== 'avoid' && !pomoGoal ? normalizeAmountGoal(habitData.amountGoal) : undefined;
  const description = sanitizeHabitDescription(habitData.description);
  const cover = sanitizeHabitCover(habitData.cover);
  const reminderTime = kind !== 'avoid' ? normalizeReminderTime(habitData.reminderTime) : undefined;

  return {
    id,
    title: habitData.title.trim(),
    category: habitData.category?.trim() || 'Geral',
    icon: habitData.icon || 'target',
    hideTitle: Boolean(habitData.hideTitle),
    ...(description ? { description } : {}),
    ...(cover ? { cover } : {}),
    period: normalizePeriod(habitData.period),
    ...(reminderTime ? { reminderTime } : {}),
    ...(habitData.featured ? { featured: true } : {}),
    ...(kind === 'avoid' ? { kind: 'avoid' as const } : {}),
    frequency: [...habitData.frequency].sort(),
    archived: Boolean(habitData.archived),
    createdAt: habitData.createdAt || now.getTime(),
    ...(pomoGoal ? { pomoGoal } : {}),
    ...(amountGoal ? { amountGoal } : {}),
    ...applyWeeklyTargetChange(
      existingHabit,
      kind === 'avoid' ? undefined : habitData.weeklyTarget,
      now
    )
  };
}
