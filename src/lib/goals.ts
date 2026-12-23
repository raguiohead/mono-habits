import { type Goal, type GoalCadence, type GoalKind } from '@/types/goal';
import { type Habit, type LogsMap, type ProgressMap, type SlipsMap } from '@/types/habit';
import { getProgress } from './amountGoals';
import { isAvoid, isAvoidScheduled, isSlipped } from './avoid';
import { addDays, parseDateKey, toDateKey } from './dateUtils';
import { countHabitCompletions } from './monolith';
import { pluralWord } from './pluralize';
import { nextWeekKey, weekDayKeys, weekStartKey } from './weekly';

export const GOAL_TITLE_MAX = 120;
export const GOAL_NOTE_MAX = 280;
export const GOAL_UNIT_MAX = 12;
export const GOAL_ID_MAX = 100;
export const MIN_GOAL_TARGET = 1;
export const MAX_GOAL_TARGET = 100000;
export const MIN_GOAL_CURRENT = 0;
export const MAX_GOAL_CURRENT = 1000000;

export const GOAL_KINDS: GoalKind[] = ['manual', 'habit-days', 'habit-amount', 'intention'];
export const GOAL_CADENCES: GoalCadence[] = ['total', 'week'];

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Gera ID único de meta compatível com as regras do Firestore (`goal-` + UUID, <= 100 chars). */
export function newGoalId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return `goal-${c.randomUUID()}`;
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return `goal-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function isValidGoalDate(value: unknown): value is string {
  return typeof value === 'string' && DATE_KEY_RE.test(value);
}

/** Rótulos em linguagem simples para os tipos de meta */
export const GOAL_KIND_LABEL: Record<GoalKind, string> = {
  manual: 'Eu conto',
  'habit-days': 'Contar dias do hábito',
  'habit-amount': 'Somar quantidade do hábito',
  intention: 'Só uma intenção'
};

export const GOAL_KIND_DESCRIPTION: Record<GoalKind, string> = {
  manual: 'Você atualiza o progresso com − e + (ex.: 12 livros no ano).',
  'habit-days': 'Soma sozinho os dias em que o hábito foi concluído.',
  'habit-amount': 'Soma sozinho a quantidade ou tempo do hábito.',
  intention: 'Sem número: você só marca quando alcançar.'
};

export const isAutomaticGoal = (goal: Pick<Goal, 'kind'>): boolean =>
  goal.kind === 'habit-days' || goal.kind === 'habit-amount';

const clampInt = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(n)));

/**
 * Normaliza e valida uma meta vinda do armazenamento local, nuvem ou formulário.
 * Retorna `null` se faltar algum campo obrigatório ou se as datas forem inválidas.
 */
export function normalizeGoal(raw: unknown): Goal | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const id = typeof r.id === 'string' ? r.id.trim().slice(0, GOAL_ID_MAX) : '';
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, GOAL_TITLE_MAX) : '';
  if (!id || !title) return null;

  const kind = GOAL_KINDS.includes(r.kind as GoalKind) ? (r.kind as GoalKind) : null;
  if (!kind) return null;

  if (!isValidGoalDate(r.startDate) || !isValidGoalDate(r.endDate)) return null;
  if (r.startDate > r.endDate) return null;

  const now = Date.now();
  const createdAt =
    typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) && r.createdAt >= 0
      ? r.createdAt
      : now;
  const updatedAt =
    typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) && r.updatedAt >= 0
      ? r.updatedAt
      : createdAt;

  const out: Goal = {
    id,
    title,
    kind,
    startDate: r.startDate,
    endDate: r.endDate,
    createdAt,
    updatedAt
  };

  if (typeof r.note === 'string') {
    const note = r.note.trim().slice(0, GOAL_NOTE_MAX);
    if (note) out.note = note;
  }

  if (typeof r.habitId === 'string') {
    const habitId = r.habitId.trim().slice(0, GOAL_ID_MAX);
    if (habitId) out.habitId = habitId;
  }

  if (kind !== 'intention') {
    if (typeof r.target === 'number' && Number.isFinite(r.target)) {
      out.target = clampInt(r.target, MIN_GOAL_TARGET, MAX_GOAL_TARGET);
    } else {
      return null;
    }
  }

  if (kind === 'manual') {
    const cur = typeof r.current === 'number' && Number.isFinite(r.current) ? r.current : 0;
    out.current = clampInt(cur, MIN_GOAL_CURRENT, MAX_GOAL_CURRENT);
    if (typeof r.unit === 'string') {
      const unit = r.unit.trim().slice(0, GOAL_UNIT_MAX);
      if (unit) out.unit = unit;
    }
  }

  if (kind === 'habit-days' || kind === 'habit-amount') {
    out.cadence = GOAL_CADENCES.includes(r.cadence as GoalCadence)
      ? (r.cadence as GoalCadence)
      : 'total';
  }

  if (r.archived === true) {
    out.archived = true;
  }

  if (typeof r.doneAt === 'number' && Number.isFinite(r.doneAt) && r.doneAt >= 0) {
    out.doneAt = r.doneAt;
  }

  return out;
}

/** Prepara objeto limpo para o Firestore (sem chaves com valor undefined). */
export function toFirestoreGoal(goal: Goal): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    id: goal.id,
    title: goal.title,
    kind: goal.kind,
    startDate: goal.startDate,
    endDate: goal.endDate,
    createdAt: goal.createdAt,
    updatedAt: goal.updatedAt
  };
  if (goal.note !== undefined && goal.note !== '') doc.note = goal.note;
  if (goal.habitId !== undefined && goal.habitId !== '') doc.habitId = goal.habitId;
  if (goal.target !== undefined) doc.target = goal.target;
  if (goal.unit !== undefined && goal.unit !== '') doc.unit = goal.unit;
  if (goal.cadence !== undefined) doc.cadence = goal.cadence;
  if (goal.current !== undefined) doc.current = goal.current;
  if (goal.archived === true) doc.archived = true;
  if (goal.doneAt !== undefined) doc.doneAt = goal.doneAt;
  return doc;
}

/** Operações locais ainda não confirmadas pelo servidor */
export interface PendingGoalOps {
  /** id -> updatedAt da gravação local pendente */
  upserts: Record<string, number>;
  /** id -> timestamp da exclusão local pendente */
  deletes: Record<string, number>;
}

export function sanitizePendingGoalOps(raw: unknown): PendingGoalOps {
  if (!raw || typeof raw !== 'object') return { upserts: {}, deletes: {} };
  const r = raw as Record<string, unknown>;
  const upserts: Record<string, number> = {};
  const deletes: Record<string, number> = {};
  if (r.upserts && typeof r.upserts === 'object') {
    for (const [k, v] of Object.entries(r.upserts as Record<string, unknown>)) {
      if (k && typeof v === 'number' && Number.isFinite(v) && v >= 0) upserts[k] = v;
    }
  }
  if (r.deletes && typeof r.deletes === 'object') {
    for (const [k, v] of Object.entries(r.deletes as Record<string, unknown>)) {
      if (k && typeof v === 'number' && Number.isFinite(v) && v >= 0) deletes[k] = v;
    }
  }
  return { upserts, deletes };
}

export interface GoalSyncDecisionInput {
  uid: string;
  lastSyncedUid: string | null;
  hasMigrated: boolean;
  fromCache: boolean;
  /** Verdadeiro quando o snapshot contém gravações locais ainda não confirmadas (eco local) */
  hasPendingWrites?: boolean;
  /** IDs individuais com `snap.metadata.hasPendingWrites === true` */
  remotePendingWriteIds?: Set<string>;
  /** Versões já tentadas nesta sessão (id -> updatedAt) para evitar laço de reenvio */
  attemptedUpserts?: Record<string, number>;
  /** Exclusões já tentadas nesta sessão (id -> deletedAt) para evitar laço de reenvio */
  attemptedDeletes?: Record<string, number>;
  localGoals: Goal[];
  remoteGoals: Goal[];
  removedRemoteIds?: Set<string>;
  pending: PendingGoalOps;
  isInitialSnapshot: boolean;
}

export interface GoalSyncDecision {
  discardLocal: boolean;
  nextLocal: Goal[];
  toUpload: Goal[];
  toDelete: string[];
  nextPending: PendingGoalOps;
  markMigrated: boolean;
  ignoredEmptyCache: boolean;
}

/**
 * Decisão pura de sincronização local ↔ nuvem para metas:
 * - Conta diferente (`lastSyncedUid !== null && lastSyncedUid !== uid`): descarta o local, não migra.
 * - Snapshot vazio vindo do cache (`fromCache`): não apaga dados locais nem marca migração.
 * - Eco local (`hasPendingWrites` ou doc em `remotePendingWriteIds`): nunca confirma upsert/delete nem marca migração.
 * - Primeira entrada da conta (`isInitialSnapshot && !hasMigrated`): mescla local → nuvem (LWW),
 *   sempre registrando pendência ao enfileirar `toUpload`.
 * - Após migração: a nuvem é a fonte da verdade; exclusões em outros aparelhos NÃO ressuscitam.
 *   Apenas metas com gravação local pendente (`pending.upserts`/`pending.deletes`) são preservadas.
 * - Controle de tentativa por sessão (`attemptedUpserts`/`attemptedDeletes`): no máximo uma tentativa
 *   por versão (`id + updatedAt` / `id + deletedAt`) por sessão, evitando laço em recusa do servidor.
 */
export function reconcileGoalsSnapshot(input: GoalSyncDecisionInput): GoalSyncDecision {
  const {
    uid,
    lastSyncedUid,
    hasMigrated,
    fromCache,
    hasPendingWrites = false,
    remotePendingWriteIds = new Set<string>(),
    attemptedUpserts = {},
    attemptedDeletes = {},
    localGoals,
    remoteGoals,
    removedRemoteIds = new Set<string>(),
    pending,
    isInitialSnapshot
  } = input;

  const isServerConfirmed = !fromCache && !hasPendingWrites;
  const isDocConfirmed = (id: string) => isServerConfirmed && !remotePendingWriteIds.has(id);
  const canTryUpsert = (id: string, updatedAt: number) => attemptedUpserts[id] !== updatedAt;
  const canTryDelete = (id: string, deletedAt: number) => attemptedDeletes[id] !== deletedAt;

  const isDifferentOwner = lastSyncedUid !== null && lastSyncedUid !== uid;
  if (isDifferentOwner) {
    return {
      discardLocal: true,
      nextLocal: fromCache && remoteGoals.length === 0 ? [] : [...remoteGoals].sort((a, b) => b.createdAt - a.createdAt),
      toUpload: [],
      toDelete: [],
      nextPending: { upserts: {}, deletes: {} },
      markMigrated: isServerConfirmed,
      ignoredEmptyCache: false
    };
  }

  // Snapshot vazio vindo exclusivamente do cache local não pode ser lido como "tudo foi apagado"
  if (fromCache && remoteGoals.length === 0 && (localGoals.length > 0 || !hasMigrated)) {
    return {
      discardLocal: false,
      nextLocal: localGoals,
      toUpload: [],
      toDelete: [],
      nextPending: {
        upserts: { ...pending.upserts },
        deletes: { ...pending.deletes }
      },
      markMigrated: false,
      ignoredEmptyCache: true
    };
  }

  const remoteById = new Map(remoteGoals.map((g) => [g.id, g]));
  const localById = new Map(localGoals.map((g) => [g.id, g]));
  const nextPending: PendingGoalOps = {
    upserts: { ...pending.upserts },
    deletes: { ...pending.deletes }
  };
  const toUpload: Goal[] = [];
  const toDelete: string[] = [];

  // Primeira entrada da conta neste aparelho: mescla local → nuvem sem duplicar nem perder
  if (isInitialSnapshot && !hasMigrated) {
    const merged = mergeGoals(
      localGoals.filter((g) => !(g.id in nextPending.deletes)),
      remoteGoals.filter((g) => !(g.id in nextPending.deletes))
    );
    for (const g of merged) {
      const remote = remoteById.get(g.id);
      if (!remote || g.updatedAt > remote.updatedAt) {
        // Sempre registra pendência ao enfileirar envio (inclusive se o snapshot veio do cache não vazio)
        nextPending.upserts[g.id] = g.updatedAt;
        if (canTryUpsert(g.id, g.updatedAt)) {
          toUpload.push(g);
        }
      } else if (isDocConfirmed(g.id)) {
        delete nextPending.upserts[g.id];
      }
    }
    for (const [id, deletedAt] of Object.entries(nextPending.deletes)) {
      if (remoteById.has(id)) {
        if (canTryDelete(id, deletedAt)) {
          toDelete.push(id);
        }
      } else if (isServerConfirmed) {
        delete nextPending.deletes[id];
      }
    }
    return {
      discardLocal: false,
      nextLocal: merged,
      toUpload,
      toDelete,
      nextPending,
      markMigrated: isServerConfirmed,
      ignoredEmptyCache: false
    };
  }

  // Após a primeira migração: a nuvem manda, exceto operações pendentes ainda não confirmadas
  const resultMap = new Map<string, Goal>();

  for (const remote of remoteGoals) {
    if (remote.id in nextPending.deletes) {
      const deletedAt = nextPending.deletes[remote.id];
      if (canTryDelete(remote.id, deletedAt)) {
        toDelete.push(remote.id);
      }
      continue;
    }
    const pendingUpdatedAt = nextPending.upserts[remote.id];
    const local = localById.get(remote.id);
    if (pendingUpdatedAt !== undefined && local && local.updatedAt > remote.updatedAt) {
      // Edição local mais nova ainda não confirmada pelo servidor (mantém local e tenta no máx 1x por sessão)
      resultMap.set(remote.id, local);
      if (canTryUpsert(remote.id, local.updatedAt)) {
        toUpload.push(local);
      }
    } else {
      // Só limpa pendência quando o documento está realmente confirmado pelo servidor (nunca em eco local)
      if (pendingUpdatedAt !== undefined && isDocConfirmed(remote.id) && remote.updatedAt >= pendingUpdatedAt) {
        delete nextPending.upserts[remote.id];
      }
      resultMap.set(remote.id, remote);
    }
  }

  // Metas locais ausentes do snapshot remoto: só mantém se houver upsert pendente
  for (const local of localGoals) {
    if (resultMap.has(local.id) || local.id in nextPending.deletes) continue;
    if (removedRemoteIds.has(local.id) && !(local.id in nextPending.upserts)) continue;
    if (local.id in nextPending.upserts) {
      resultMap.set(local.id, local);
      if (canTryUpsert(local.id, local.updatedAt)) {
        toUpload.push(local);
      }
    }
    // Caso contrário: excluída em outro aparelho -> não ressuscita
  }

  // Só limpa deletes quando o servidor confirmou a ausência do documento (nunca em eco local)
  if (isServerConfirmed) {
    for (const id of Object.keys(nextPending.deletes)) {
      if (!remoteById.has(id)) {
        delete nextPending.deletes[id];
      }
    }
  }

  const nextLocal = Array.from(resultMap.values()).sort((a, b) => b.createdAt - a.createdAt);
  return {
    discardLocal: false,
    nextLocal,
    toUpload,
    toDelete,
    nextPending,
    markMigrated: false,
    ignoredEmptyCache: false
  };
}

/**
 * Mescla metas locais e remotas usando LWW (`updatedAt`), sem duplicar nem perder metas.
 * IDs explicitamente removidos no servidor são descartados.
 */
export function mergeGoals(
  local: Goal[],
  remote: Goal[],
  removedRemoteIds: Set<string> = new Set()
): Goal[] {
  const map = new Map<string, Goal>();
  for (const g of local) {
    if (removedRemoteIds.has(g.id)) continue;
    map.set(g.id, g);
  }
  for (const g of remote) {
    const existing = map.get(g.id);
    if (!existing || g.updatedAt >= existing.updatedAt) {
      map.set(g.id, g);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
}

/** Remove o vínculo do hábito excluído sem apagar a meta (metas automáticas mantêm título e prazo). */
export function detachHabitFromGoals(goals: Goal[], habitId: string, now = Date.now()): {
  next: Goal[];
  changed: Goal[];
} {
  const changed: Goal[] = [];
  const next = goals.map((g) => {
    if (g.habitId !== habitId) return g;
    const { habitId: _removed, ...rest } = g;
    const updated: Goal = { ...rest, updatedAt: now };
    changed.push(updated);
    return updated;
  });
  return { next, changed };
}

export interface GoalDateShortcut {
  id: 'this-year' | 'next-year' | 'this-quarter';
  label: string;
  startDate: string;
  endDate: string;
}

/** Atalhos de prazo para o formulário de meta */
export function getGoalDateShortcuts(today: Date = new Date()): GoalDateShortcut[] {
  const year = today.getFullYear();
  const quarterIndex = Math.floor(today.getMonth() / 3);
  const qStartMonth = quarterIndex * 3;
  const qStart = new Date(year, qStartMonth, 1);
  const qEnd = new Date(year, qStartMonth + 3, 0);

  return [
    {
      id: 'this-year',
      label: 'Este ano',
      startDate: `${year}-01-01`,
      endDate: `${year}-12-31`
    },
    {
      id: 'next-year',
      label: 'Próximo ano',
      startDate: `${year + 1}-01-01`,
      endDate: `${year + 1}-12-31`
    },
    {
      id: 'this-quarter',
      label: 'Este trimestre',
      startDate: toDateKey(qStart),
      endDate: toDateKey(qEnd)
    }
  ];
}

export type GoalPace = 'on-track' | 'behind';
export type GoalGroup = 'active' | 'done' | 'ended' | 'archived';

export interface GoalProgressResult {
  current: number;
  target: number | null;
  /** Limitado a 0..100 para barra de progresso */
  percent: number;
  /** A meta foi alcançada no critério do seu tipo? */
  reached: boolean;
  /** Grupo de exibição na lista */
  group: GoalGroup;
  /** Dias restantes até `endDate` (0 se já encerrou) */
  remainingDays: number;
  /** 'on-track' | 'behind' — apenas para metas acumuladas em andamento */
  pace: GoalPace | null;
  /** Verdadeiro se for meta automática cujo hábito ligado não existe mais */
  habitMissing: boolean;
  /** Apenas para cadência semanal: início da semana atual (segunda) */
  currentWeekKey: string | null;
  /** Apenas para cadência semanal: semanas já cumpridas no período até hoje */
  weeksMet: number;
  /** Apenas para cadência semanal: total de semanas sobrepostas ao período até hoje */
  weeksTotal: number;
}

const DAY_MS = 86_400_000;

function diffDaysInclusive(startKey: string, endKey: string): number {
  if (startKey > endKey) return 0;
  const s = parseDateKey(startKey).getTime();
  const e = parseDateKey(endKey).getTime();
  return Math.round((e - s) / DAY_MS) + 1;
}

/**
 * Conta dias concluídos de um hábito dentro de `[rangeStart, rangeEnd]` (datas futuras já excluídas).
 * Reaproveita `countHabitCompletions` quando o intervalo cobre toda a vida do hábito;
 * caso contrário filtra `logs` / `slips` respeitando hábitos a evitar.
 */
function countHabitDaysInRange(
  habit: Habit,
  rangeStart: string,
  rangeEnd: string,
  logs: LogsMap,
  slips: SlipsMap,
  today: Date
): number {
  if (rangeStart > rangeEnd) return 0;
  const todayKey = toDateKey(today);
  const effectiveEnd = rangeEnd < todayKey ? rangeEnd : todayKey;
  if (rangeStart > effectiveEnd) return 0;

  const createdKey = habit.createdAt && habit.createdAt > 0 ? toDateKey(new Date(habit.createdAt)) : '';

  if (isAvoid(habit)) {
    const start = createdKey && createdKey > rangeStart ? createdKey : rangeStart;
    if (start > effectiveEnd) return 0;
    const activeCopy: Habit = habit.archived ? { ...habit, archived: false } : habit;
    let total = 0;
    for (
      let cursor = parseDateKey(start);
      toDateKey(cursor) <= effectiveEnd;
      cursor = addDays(cursor, 1)
    ) {
      if (!isAvoidScheduled(activeCopy, cursor)) continue;
      if (!isSlipped(slips, toDateKey(cursor), habit.id)) {
        total += 1;
      }
    }
    return total;
  }

  // Reaproveita `countHabitCompletions` quando não há registros fora do período [rangeStart, todayKey]
  const hasBeforeRange = Object.entries(logs).some(
    ([dateKey, ids]) => dateKey < rangeStart && Array.isArray(ids) && ids.includes(habit.id)
  );
  if (effectiveEnd === todayKey && !hasBeforeRange) {
    return countHabitCompletions(habit, logs, slips, today);
  }

  let total = 0;
  for (const [dateKey, ids] of Object.entries(logs)) {
    if (dateKey < rangeStart || dateKey > effectiveEnd) continue;
    if (Array.isArray(ids) && ids.includes(habit.id)) {
      total += 1;
    }
  }
  return total;
}

/** Soma o progresso numérico diário de um hábito dentro de `[rangeStart, rangeEnd]`. */
function sumHabitAmountInRange(
  habitId: string,
  rangeStart: string,
  rangeEnd: string,
  progress: ProgressMap,
  todayKey: string
): number {
  if (rangeStart > rangeEnd) return 0;
  const effectiveEnd = rangeEnd < todayKey ? rangeEnd : todayKey;
  if (rangeStart > effectiveEnd) return 0;

  let total = 0;
  for (
    let cursor = parseDateKey(rangeStart);
    toDateKey(cursor) <= effectiveEnd;
    cursor = addDays(cursor, 1)
  ) {
    total += getProgress(progress, toDateKey(cursor), habitId);
  }
  return total;
}

/**
 * Calcula progresso, percentual, prazo restante, ritmo e semanas cumpridas de uma meta.
 * Datas futuras nunca contam. Dias fora de `[startDate, endDate]` nunca contam.
 */
export function computeGoalProgress(
  goal: Goal,
  habits: Habit[],
  logs: LogsMap,
  progress: ProgressMap = {},
  slips: SlipsMap = {},
  today: Date = new Date()
): GoalProgressResult {
  const todayKey = toDateKey(today);
  const ended = todayKey > goal.endDate;
  const remainingDays = ended ? 0 : diffDaysInclusive(todayKey, goal.endDate);
  const habit = goal.habitId ? habits.find((h) => h.id === goal.habitId) : undefined;
  const habitMissing = isAutomaticGoal(goal) && !habit;

  let current = 0;
  const target = goal.kind === 'intention' ? null : (goal.target ?? 1);
  let currentWeekKey: string | null = null;
  let weeksMet = 0;
  let weeksTotal = 0;
  let reached = false;

  if (goal.kind === 'intention') {
    reached = Boolean(goal.doneAt);
    current = reached ? 1 : 0;
  } else if (goal.kind === 'manual') {
    current = Math.max(0, Math.round(goal.current ?? 0));
    reached = current >= target! || Boolean(goal.doneAt);
  } else if (goal.kind === 'habit-days' || goal.kind === 'habit-amount') {
    const cadence = goal.cadence ?? 'total';
    const effectiveEnd = goal.endDate < todayKey ? goal.endDate : todayKey;

    if (cadence === 'week') {
      currentWeekKey = weekStartKey(today);
      const thisWeekDays = weekDayKeys(currentWeekKey);
      const wStart = thisWeekDays[0] > goal.startDate ? thisWeekDays[0] : goal.startDate;
      const wEnd = thisWeekDays[6] < effectiveEnd ? thisWeekDays[6] : effectiveEnd;

      if (habit && wStart <= wEnd) {
        current =
          goal.kind === 'habit-days'
            ? countHabitDaysInRange(habit, wStart, wEnd, logs, slips, today)
            : sumHabitAmountInRange(habit.id, wStart, wEnd, progress, todayKey);
      }

      // Calcula semanas cumpridas no período até hoje (segunda a domingo)
      if (goal.startDate <= effectiveEnd) {
        let wk = weekStartKey(parseDateKey(goal.startDate));
        const lastWk = weekStartKey(parseDateKey(effectiveEnd));
        for (let i = 0; i < 600 && wk <= lastWk; i++) {
          const days = weekDayKeys(wk);
          const s = days[0] > goal.startDate ? days[0] : goal.startDate;
          const e = days[6] < effectiveEnd ? days[6] : effectiveEnd;
          if (s <= e) {
            weeksTotal += 1;
            if (habit) {
              const val =
                goal.kind === 'habit-days'
                  ? countHabitDaysInRange(habit, s, e, logs, slips, today)
                  : sumHabitAmountInRange(habit.id, s, e, progress, todayKey);
              if (val >= target!) weeksMet += 1;
            }
          }
          wk = nextWeekKey(wk);
        }
      }

      reached = current >= target!;
    } else {
      if (habit && goal.startDate <= effectiveEnd) {
        current =
          goal.kind === 'habit-days'
            ? countHabitDaysInRange(habit, goal.startDate, effectiveEnd, logs, slips, today)
            : sumHabitAmountInRange(habit.id, goal.startDate, effectiveEnd, progress, todayKey);
      }
      reached = current >= target!;
    }
  }

  const percent =
    target !== null && target > 0
      ? Math.min(100, Math.max(0, Math.round((current / target) * 100)))
      : reached
        ? 100
        : 0;

  // Grupo de exibição
  let group: GoalGroup;
  if (goal.archived) {
    group = 'archived';
  } else if (goal.kind !== 'intention' && (goal.cadence ?? 'total') === 'week') {
    group = ended ? 'ended' : 'active';
  } else if (reached) {
    group = 'done';
  } else if (ended) {
    group = 'ended';
  } else {
    group = 'active';
  }

  // Ritmo gentil (apenas para metas acumuladas ativas, já iniciadas e não alcançadas)
  let pace: GoalPace | null = null;
  const isTotalAccumulated =
    goal.kind === 'manual' ||
    ((goal.kind === 'habit-days' || goal.kind === 'habit-amount') && (goal.cadence ?? 'total') === 'total');

  if (
    isTotalAccumulated &&
    target !== null &&
    !goal.archived &&
    !reached &&
    !ended &&
    todayKey >= goal.startDate
  ) {
    const totalDays = diffDaysInclusive(goal.startDate, goal.endDate);
    const elapsedDays = diffDaysInclusive(goal.startDate, todayKey);
    if (totalDays > 0 && elapsedDays > 0) {
      const expected = Math.floor((elapsedDays / totalDays) * target);
      pace = current >= expected ? 'on-track' : 'behind';
    }
  }

  return {
    current,
    target,
    percent,
    reached,
    group,
    remainingDays,
    pace,
    habitMissing,
    currentWeekKey,
    weeksMet,
    weeksTotal
  };
}

export const PACE_LABEL: Record<GoalPace, string> = {
  'on-track': 'No ritmo',
  behind: 'Atrás do ritmo'
};

/**
 * Formata o valor exibido na meta (ex.: "5 de 12 livros", "90 de 150 min esta semana").
 * Quando `discreet` é true, omite a unidade textual para preservar privacidade.
 */
export function formatGoalValue(
  goal: Goal,
  result: GoalProgressResult,
  habit: Habit | undefined,
  discreet: boolean
): string {
  if (goal.kind === 'intention') {
    return result.reached ? 'Alcançada' : 'Intenção ativa';
  }

  const target = result.target ?? goal.target ?? 0;
  const isWeekly = goal.cadence === 'week';

  // Meta semanal já encerrada: mostra o resumo de semanas cumpridas em vez de "esta semana"
  if (isWeekly && result.group === 'ended') {
    if (result.weeksTotal <= 0) return 'Sem semanas no período';
    return `${result.weeksMet} de ${result.weeksTotal} ${pluralWord(result.weeksTotal, 'semana cumprida', 'semanas cumpridas')}`;
  }

  const suffix = isWeekly ? ' esta semana' : '';

  if (goal.kind === 'manual') {
    const unit = !discreet && goal.unit ? ` ${goal.unit}` : '';
    return `${result.current} de ${target}${unit}`;
  }

  if (goal.kind === 'habit-days') {
    const unit = habit && isAvoid(habit) ? pluralWord(target, 'dia limpo', 'dias limpos') : pluralWord(target, 'dia', 'dias');
    return `${result.current} de ${target} ${unit}${suffix}`;
  }

  // habit-amount
  if (discreet || !habit?.amountGoal) {
    return `${result.current} de ${target}${suffix}`;
  }
  const unit = habit.amountGoal.type === 'minutes' ? 'min' : habit.amountGoal.unit ?? '';
  return `${result.current} de ${target}${unit ? ` ${unit}` : ''}${suffix}`;
}

/** Formata data 'YYYY-MM-DD' para 'DD/MM/YYYY' */
export function formatShortDate(dateKey: string): string {
  if (!DATE_KEY_RE.test(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

/** Texto curto de prazo restante */
export function formatGoalDeadline(goal: Goal, today: Date = new Date()): string {
  const todayKey = toDateKey(today);
  if (todayKey < goal.startDate) {
    return `Começa em ${formatShortDate(goal.startDate)}`;
  }
  if (todayKey > goal.endDate) {
    return `Encerrada em ${formatShortDate(goal.endDate)}`;
  }
  const remaining = diffDaysInclusive(todayKey, goal.endDate);
  if (remaining <= 1) return 'Encerra hoje';
  return `Faltam ${remaining} dias`;
}
