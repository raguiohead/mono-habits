import { type GracesMap, type Habit, type LogsMap, type SlipsMap } from '@/types/habit';
import { calculateRetentionRate, generateHeatmapDays } from './analytics';
import { isAvoid, isSlipped } from './avoid';
import { addDays, parseDateKey, toDateKey } from './dateUtils';

/** Limiares acumulados de check-ins para cada nível do Monólito (0 a 12) */
export const MONOLITH_THRESHOLDS = [0, 5, 15, 30, 50, 80, 120, 170, 230, 300, 400, 520, 666] as const;

export const MAX_MONOLITH_LEVEL = MONOLITH_THRESHOLDS.length - 1;

export type MonolithClarity = 0 | 1 | 2 | 3;

export const CLARITY_LABELS: Record<MonolithClarity, string> = {
  0: 'Apagado',
  1: 'Tênue',
  2: 'Visível',
  3: 'Nítido'
};

/** Opacidade aplicada às camadas construídas conforme a nitidez dos últimos 7 dias */
export const CLARITY_OPACITY: Record<MonolithClarity, number> = {
  0: 0.35,
  1: 0.56,
  2: 0.78,
  3: 1
};

export interface MonolithInput {
  habits: Habit[];
  logs: LogsMap;
  slips?: SlipsMap;
  graces?: GracesMap;
  today?: Date;
  /** Último nível já visto: impede que o Monólito perca camadas */
  seenLevel?: number | null;
}

export interface MonolithState {
  level: number;
  layers: number;
  nextAt: number | null;
  clarity: MonolithClarity;
  /** Total acumulado de check-ins (incluindo dias limpos de hábitos a evitar) */
  total: number;
  /** Check-ins restantes até a próxima camada (0 no nível máximo) */
  remaining: number;
  /** Taxa de conclusão dos últimos 7 dias (0–100) */
  weekRate: number;
  /** Quantidade de dias (de 7) com ao menos uma conclusão na última semana */
  activeDaysLastWeek: number;
}

export function clampMonolithLevel(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(MAX_MONOLITH_LEVEL, Math.floor(level)));
}

/** Calcula o nível (0–12) correspondente a um total acumulado de conclusões */
export function levelForTotal(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  for (let lvl = MAX_MONOLITH_LEVEL; lvl >= 0; lvl--) {
    if (total >= MONOLITH_THRESHOLDS[lvl]) return lvl;
  }
  return 0;
}

/** Faixa de nitidez pela taxa de conclusão dos últimos 7 dias: <25% → 0, <50% → 1, <80% → 2, senão 3 */
export function clarityForRate(rate: number): MonolithClarity {
  if (rate < 25) return 0;
  if (rate < 50) return 1;
  if (rate < 80) return 2;
  return 3;
}

function countAvoidCleanDays(habit: Habit, slips: SlipsMap, todayDate: Date): number {
  const freq = habit.frequency || [];
  if (freq.length === 0) return 0;

  const minAllowedMs = new Date(2020, 0, 1).getTime();
  const createdKey = habit.createdAt && habit.createdAt > 0 ? toDateKey(new Date(habit.createdAt)) : '';
  let start = createdKey ? parseDateKey(createdKey) : addDays(todayDate, -365);
  if (start.getTime() < minAllowedMs) start = new Date(2020, 0, 1);
  if (start.getTime() > todayDate.getTime()) return 0;

  let total = 0;
  for (let cursor = start; cursor.getTime() <= todayDate.getTime(); cursor = addDays(cursor, 1)) {
    if (!freq.includes(cursor.getDay())) continue;
    if (!isSlipped(slips, toDateKey(cursor), habit.id)) {
      total += 1;
    }
  }
  return total;
}

/**
 * Conta o total acumulado de conclusões de um único hábito até `today`:
 * - hábito a construir (ativo ou arquivado): dias únicos com `habit.id` em `logs` até `today`;
 * - hábito a evitar (ativo ou arquivado): dias agendados sem escorregão desde a criação até `today`.
 */
export function countHabitCompletions(
  habit: Habit,
  logs: LogsMap,
  slips: SlipsMap = {},
  today: Date = new Date()
): number {
  const todayKey = toDateKey(today);
  const todayDate = parseDateKey(todayKey);

  if (isAvoid(habit)) {
    return countAvoidCleanDays(habit, slips, todayDate);
  }

  let total = 0;
  for (const [dateKey, ids] of Object.entries(logs)) {
    if (dateKey > todayKey || !Array.isArray(ids)) continue;
    if (ids.includes(habit.id)) {
      total += 1;
    }
  }
  return total;
}

/**
 * Soma o total acumulado de conclusões até `today`:
 * - hábitos a construir: todos os registros únicos em `logs` até `today` (inclusive de hábitos arquivados);
 * - hábitos a evitar ativos: todos os dias agendados sem escorregão desde a criação até `today`.
 */
export function countTotalCompletions(
  habits: Habit[],
  logs: LogsMap,
  slips: SlipsMap = {},
  today: Date = new Date()
): number {
  const todayKey = toDateKey(today);
  const todayDate = parseDateKey(todayKey);
  const avoidIds = new Set(habits.filter(isAvoid).map((h) => h.id));
  let total = 0;

  for (const [dateKey, ids] of Object.entries(logs)) {
    if (dateKey > todayKey || !Array.isArray(ids)) continue;
    const unique = new Set(ids);
    for (const id of unique) {
      if (typeof id === 'string' && id.length > 0 && !avoidIds.has(id)) {
        total += 1;
      }
    }
  }

  for (const habit of habits) {
    if (!isAvoid(habit) || habit.archived) continue;
    total += countAvoidCleanDays(habit, slips, todayDate);
  }

  return total;
}

/** Estado completo do Monólito: camadas acumuladas (nunca diminuem) + nitidez da última semana */
export function monolithState({
  habits,
  logs,
  slips = {},
  graces = {},
  today = new Date(),
  seenLevel = null
}: MonolithInput): MonolithState {
  const total = countTotalCompletions(habits, logs, slips, today);
  const computedLevel = levelForTotal(total);
  const floor = sanitizeMonolithSeen(seenLevel) ?? 0;
  const level = Math.max(computedLevel, floor);
  const layers = level;
  const nextAt = level < MAX_MONOLITH_LEVEL ? MONOLITH_THRESHOLDS[level + 1] : null;
  const remaining = nextAt !== null ? Math.max(0, nextAt - total) : 0;

  const weekDays = generateHeatmapDays(habits, logs, today, 7, graces, slips);
  const weekRate = calculateRetentionRate(weekDays, 7);
  const clarity = clarityForRate(weekRate);
  const activeDaysLastWeek = weekDays.filter((d) => d.scheduledCount > 0 && d.completedCount > 0).length;

  return {
    level,
    layers,
    nextAt,
    clarity,
    total,
    remaining,
    weekRate,
    activeDaysLastWeek
  };
}

/** Valida o último nível visto lido do localStorage */
export function sanitizeMonolithSeen(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return null;
  if (raw < 0 || raw > MAX_MONOLITH_LEVEL) return null;
  return raw;
}

/**
 * Detecta subida de nível do Monólito (mesmo padrão de `milestones.ts`):
 * - `seenLevel === null`: primeira execução, semeia em silêncio sem disparar aviso;
 * - `currentLevel > seenLevel`: avisa e atualiza `nextSeen`;
 * - caso contrário: nunca reduz `nextSeen`.
 */
export function detectMonolithLevelUp(
  currentLevel: number,
  seenLevel: number | null
): { leveledUp: boolean; nextSeen: number } {
  const clamped = clampMonolithLevel(currentLevel);
  if (seenLevel === null) {
    return { leveledUp: false, nextSeen: clamped };
  }
  const safeSeen = clampMonolithLevel(seenLevel);
  if (clamped > safeSeen) {
    return { leveledUp: true, nextSeen: clamped };
  }
  return { leveledUp: false, nextSeen: safeSeen };
}

/** Descrição acessível do Monólito para leitores de tela */
export function monolithAriaLabel(state: Pick<MonolithState, 'level' | 'nextAt' | 'remaining'>): string {
  if (state.nextAt === null) {
    return `Monólito nível ${state.level}, completo`;
  }
  const unit = state.remaining === 1 ? 'check-in' : 'check-ins';
  return `Monólito nível ${state.level}, próxima camada em ${state.remaining} ${unit}`;
}

/** Linha curta explicando a nitidez da última semana no cartão do Grafo */
export function monolithClaritySummary(clarity: MonolithClarity, activeDaysLastWeek: number): string {
  const days = Math.max(0, Math.min(7, Math.round(activeDaysLastWeek)));
  return `${CLARITY_LABELS[clarity]}: ${days} de 7 dias na última semana`;
}

// ---------- Geometria pura (compartilhada entre Monolith.tsx em SVG e shareCanvas.ts em Canvas 2D) ----------

export const MONOLITH_VIEWBOX = 160;

export interface MonolithRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
}

export interface MonolithLayerGeometry extends MonolithRect {
  /** Índice da camada (0 = base, 11 = topo) */
  index: number;
  filled: boolean;
  isNewest: boolean;
  /** 0..4 = escala zinc progressiva da base ao topo; 5 = camada mais nova (--color-fg); null = não construída */
  toneIndex: 0 | 1 | 2 | 3 | 4 | 5 | null;
}

export interface MonolithGeometry {
  viewBox: number;
  plinth: MonolithRect;
  layers: MonolithLayerGeometry[];
}

/**
 * Forma escolhida: Monólito escalonado (12 estratos horizontais com afunilamento suave da base ao topo
 * sobre um plinto contínuo). Camadas construídas são sólidas; camadas futuras são contornos vazados,
 * preservando legibilidade em 64 px, 160 px, claro, escuro e alto contraste.
 */
export function buildMonolithGeometry(level: number): MonolithGeometry {
  const clamped = clampMonolithLevel(level);
  const layers: MonolithLayerGeometry[] = [];

  for (let i = 0; i < MAX_MONOLITH_LEVEL; i++) {
    const width = 100 - i * 4; // 100 na base até 56 no topo
    const x = (MONOLITH_VIEWBOX - width) / 2;
    const height = 7.5;
    const y = 134 - i * 10;
    const filled = i < clamped;
    const isNewest = filled && i === clamped - 1;
    let toneIndex: MonolithLayerGeometry['toneIndex'] = null;
    if (filled) {
      if (isNewest) {
        toneIndex = 5;
      } else {
        const stop = Math.min(4, Math.floor((i / Math.max(1, clamped - 1)) * 5));
        toneIndex = stop as 0 | 1 | 2 | 3 | 4;
      }
    }
    layers.push({ index: i, x, y, width, height, rx: 2, filled, isNewest, toneIndex });
  }

  return {
    viewBox: MONOLITH_VIEWBOX,
    plinth: { x: 24, y: 144, width: 112, height: 3, rx: 1.5 },
    layers
  };
}
