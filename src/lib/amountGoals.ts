import { type Habit, type HabitAmountGoal, type ProgressMap } from '@/types/habit';
import { normalizePomoGoal } from './pomoGoals';

export const MIN_AMOUNT_TARGET = 1;
export const MAX_AMOUNT_TARGET = 1000;
export const MIN_AMOUNT_STEP = 1;
export const MAX_AMOUNT_STEP = 100;
export const AMOUNT_UNIT_MAX = 12;

export const DEFAULT_COUNT_TARGET = 8;
export const DEFAULT_MINUTES_TARGET = 30;
export const DEFAULT_COUNT_STEP = 1;
export const DEFAULT_MINUTES_STEP = 5;

/** Teto do progresso registrado em um dia: até 10× a meta */
export const MAX_PROGRESS_MULTIPLIER = 10;

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

/** Passo padrão de incremento/decremento da meta (1 para quantidade, 5 para tempo em minutos) */
export function getAmountStep(goal: HabitAmountGoal): number {
  if (typeof goal.step === 'number' && Number.isFinite(goal.step)) {
    return clamp(goal.step, MIN_AMOUNT_STEP, MAX_AMOUNT_STEP);
  }
  return goal.type === 'minutes' ? DEFAULT_MINUTES_STEP : DEFAULT_COUNT_STEP;
}

/** Valida uma meta de quantidade/tempo vinda de dados salvos ou do formulário; devolve undefined se inválida */
export function normalizeAmountGoal(raw: unknown): HabitAmountGoal | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  if (v.type !== 'count' && v.type !== 'minutes') return undefined;
  if (typeof v.target !== 'number' || !Number.isFinite(v.target)) return undefined;

  const out: HabitAmountGoal = {
    type: v.type,
    target: clamp(v.target, MIN_AMOUNT_TARGET, MAX_AMOUNT_TARGET)
  };

  if (v.type === 'count' && typeof v.unit === 'string') {
    const unit = v.unit.trim().slice(0, AMOUNT_UNIT_MAX).trim();
    if (unit) out.unit = unit;
  }

  if (typeof v.step === 'number' && Number.isFinite(v.step)) {
    out.step = clamp(v.step, MIN_AMOUNT_STEP, MAX_AMOUNT_STEP);
  }

  return out;
}

/**
 * Normaliza `amountGoal` na leitura de um hábito: descarta se for inválido, se o hábito for do tipo
 * `avoid` ou se já tiver `pomoGoal` (exclusão mútua).
 */
export function withNormalizedAmountGoal<
  T extends { kind?: unknown; pomoGoal?: unknown; amountGoal?: unknown }
>(habit: T): T {
  if (!('amountGoal' in habit)) return habit;
  const { amountGoal, ...rest } = habit;
  if (habit.kind === 'avoid' || normalizePomoGoal(habit.pomoGoal)) {
    return rest as T;
  }
  const clean = normalizeAmountGoal(amountGoal);
  return (clean ? { ...rest, amountGoal: clean } : rest) as T;
}

/** Lê o valor numérico registrado para o hábito no dia (0 se ausente ou inválido) */
export function getProgress(progress: ProgressMap, dateKey: string, habitId: string): number {
  const val = progress[dateKey]?.[habitId];
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
}

/**
 * Atualiza o valor numérico do hábito no dia, limitando entre 0 e 10 × target.
 * Valores zerados são removidos do mapa (e a data é removida se ficar vazia).
 */
export function setProgress(
  progress: ProgressMap,
  dateKey: string,
  habitId: string,
  value: number,
  target?: number
): ProgressMap {
  if (!Number.isFinite(value)) return progress;
  const max =
    typeof target === 'number' && Number.isFinite(target) && target > 0
      ? Math.round(target) * MAX_PROGRESS_MULTIPLIER
      : MAX_AMOUNT_TARGET * MAX_PROGRESS_MULTIPLIER;
  const clamped = clamp(value, 0, max);

  const prevDay = progress[dateKey];
  const prevValue = prevDay?.[habitId] ?? 0;
  if (clamped === prevValue && (clamped > 0 || !prevDay || !(habitId in prevDay))) {
    return progress;
  }

  if (clamped === 0) {
    if (!prevDay || !(habitId in prevDay)) return progress;
    const { [habitId]: _removed, ...restDay } = prevDay;
    const next = { ...progress };
    if (Object.keys(restDay).length > 0) next[dateKey] = restDay;
    else delete next[dateKey];
    return next;
  }

  return {
    ...progress,
    [dateKey]: {
      ...(prevDay || {}),
      [habitId]: clamped
    }
  };
}

/** O valor atingiu (ou passou) a meta diária do hábito? */
export function isAmountComplete(habit: Pick<Habit, 'amountGoal'>, value: number): boolean {
  if (!habit.amountGoal) return false;
  return Number.isFinite(value) && value >= habit.amountGoal.target;
}

/** Proporção de progresso no dia (0..1) para preenchimento visual do checkbox */
export function amountProgressRatio(habit: Pick<Habit, 'amountGoal'>, value: number): number {
  if (!habit.amountGoal || habit.amountGoal.target <= 0 || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value / habit.amountGoal.target));
}

/**
 * Rótulo curto do progresso: "3/8 copos", "20/30 min" ou "3/8" (sem unidade ou em Modo Discreto).
 */
export function amountLabel(
  habit: Pick<Habit, 'amountGoal'>,
  value: number,
  discreet = false
): string {
  if (!habit.amountGoal) return '';
  const current = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const base = `${current}/${habit.amountGoal.target}`;
  if (discreet) return base;
  if (habit.amountGoal.type === 'minutes') return `${base} min`;
  return habit.amountGoal.unit ? `${base} ${habit.amountGoal.unit}` : base;
}

/**
 * Avalia o efeito de mudar o progresso de um hábito sobre a conclusão do dia:
 * - 'complete': cruzou a meta para cima (não estava concluído e agora atingiu a meta);
 * - 'uncomplete': caiu abaixo da meta (estava concluído e agora ficou abaixo);
 * - 'none': manteve o estado de conclusão.
 */
export function evaluateAmountCompletion(
  habit: Pick<Habit, 'amountGoal'>,
  nextValue: number,
  wasComplete: boolean
): 'complete' | 'uncomplete' | 'none' {
  const nowComplete = isAmountComplete(habit, nextValue);
  if (!wasComplete && nowComplete) return 'complete';
  if (wasComplete && !nowComplete) return 'uncomplete';
  return 'none';
}

/** Sanitiza o mapa de progresso vindo do armazenamento local ou da nuvem */
export function sanitizeProgress(raw: unknown): ProgressMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: ProgressMap = {};
  const hardMax = MAX_AMOUNT_TARGET * MAX_PROGRESS_MULTIPLIER;

  for (const [dateKey, dayRaw] of Object.entries(raw as Record<string, unknown>)) {
    if (!DATE_KEY_RE.test(dateKey) || !dayRaw || typeof dayRaw !== 'object' || Array.isArray(dayRaw)) continue;
    const cleanDay: Record<string, number> = {};
    for (const [habitId, val] of Object.entries(dayRaw as Record<string, unknown>)) {
      if (habitId.length === 0 || typeof val !== 'number' || !Number.isFinite(val)) continue;
      const clamped = clamp(val, 0, hardMax);
      if (clamped > 0) cleanDay[habitId] = clamped;
    }
    if (Object.keys(cleanDay).length > 0) out[dateKey] = cleanDay;
  }

  return out;
}
