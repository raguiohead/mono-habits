import { type PomoSession, type PomoTask } from '@/types/habit';
import { DAYS_SHORT, addDays, parseDateKey, toDateKey } from './dateUtils';

export const MIN_TASK_POMOS = 1;
export const MAX_TASK_POMOS = 12;
export const DEFAULT_TASK_POMOS = 2;
export const MAX_TASK_TITLE_LENGTH = 200;
export const MAX_TASK_NOTES_LENGTH = 1000;

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_KEY_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Valida formato YYYY-MM-DD e garante que é uma data real do calendário */
export function isValidTaskDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** Valida horário no formato HH:MM (00:00..23:59) */
export function isValidTaskTime(value: unknown): value is string {
  return typeof value === 'string' && TIME_KEY_RE.test(value);
}

export interface TaskProgress {
  /** Quantidade de sessões de foco concluídas para esta tarefa */
  done: number;
  /** Meta de estimativa em pomos (1..12) */
  target: number;
  /** Razão de conclusão entre 0 e 1 */
  ratio: number;
  /** Se a estimativa planejada de pomos foi atingida ou superada */
  met: boolean;
}

const clampPomos = (n: number) =>
  Math.min(MAX_TASK_POMOS, Math.max(MIN_TASK_POMOS, Math.round(Number.isFinite(n) ? n : DEFAULT_TASK_POMOS)));

/**
 * Progresso de uma tarefa contando todas as sessões de foco concluídas vinculadas a ela (todas as datas).
 */
export function taskProgress(task: PomoTask, sessions: PomoSession[]): TaskProgress {
  const completedFocusCount = sessions.reduce((acc, s) => {
    if (s.kind === 'focus' && s.completed && s.taskId === task.id) {
      return acc + 1;
    }
    return acc;
  }, 0);

  const target = clampPomos(task.estimatedPomos);
  const ratio = target > 0 ? Math.min(1, completedFocusCount / target) : 0;
  const met = completedFocusCount >= target;

  return {
    done: completedFocusCount,
    target,
    ratio,
    met
  };
}

/**
 * Verifica se uma tarefa ativa com prazo está atrasada em relação a `now`.
 */
export function isTaskOverdue(
  task: Pick<PomoTask, 'dueDate' | 'dueTime' | 'done'>,
  now: Date = new Date()
): boolean {
  if (task.done || !task.dueDate || !isValidTaskDate(task.dueDate)) return false;
  const todayKey = toDateKey(now);
  if (task.dueDate < todayKey) return true;
  if (task.dueDate > todayKey) return false;
  if (task.dueTime && isValidTaskTime(task.dueTime)) {
    const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return task.dueTime < nowTime;
  }
  return false;
}

/**
 * Formata data e hora da tarefa para exibição em JetBrains Mono caixa alta
 * (ex.: "HOJE · 19:00", "AMANHÃ · 09:00", "QUA 18/12").
 */
export function formatTaskDue(
  dueDate: string,
  dueTime?: string,
  now: Date = new Date()
): string {
  const todayKey = toDateKey(now);
  const tomorrowKey = toDateKey(addDays(now, 1));
  const yesterdayKey = toDateKey(addDays(now, -1));

  let datePart: string;
  if (dueDate === todayKey) {
    datePart = 'HOJE';
  } else if (dueDate === tomorrowKey) {
    datePart = 'AMANHÃ';
  } else if (dueDate === yesterdayKey) {
    datePart = 'ONTEM';
  } else {
    const dt = parseDateKey(dueDate);
    const dayName = DAYS_SHORT[dt.getDay()].toUpperCase();
    const dd = String(dt.getDate()).padStart(2, '0');
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    datePart =
      dt.getFullYear() === now.getFullYear()
        ? `${dayName} ${dd}/${mm}`
        : `${dayName} ${dd}/${mm}/${dt.getFullYear()}`;
  }

  return dueTime && isValidTaskTime(dueTime) ? `${datePart} · ${dueTime}` : datePart;
}

/**
 * Ordena tarefas ativas: atrasadas e de hoje primeiro, depois por data/hora,
 * depois pela ordem manual atual (e data de criação como desempate).
 */
export function sortActiveTasks(tasks: PomoTask[], _todayKey?: string): PomoTask[] {
  return [...tasks].sort((a, b) => {
    const aHasDate = Boolean(a.dueDate);
    const bHasDate = Boolean(b.dueDate);

    if (aHasDate && !bHasDate) return -1;
    if (!aHasDate && bHasDate) return 1;

    if (aHasDate && bHasDate) {
      if (a.dueDate! !== b.dueDate!) {
        return a.dueDate!.localeCompare(b.dueDate!);
      }
      const aHasTime = Boolean(a.dueTime);
      const bHasTime = Boolean(b.dueTime);
      if (aHasTime && !bHasTime) return -1;
      if (!aHasTime && bHasTime) return 1;
      if (aHasTime && bHasTime && a.dueTime! !== b.dueTime!) {
        return a.dueTime!.localeCompare(b.dueTime!);
      }
    }

    if (a.order !== b.order) return a.order - b.order;
    return a.createdAt - b.createdAt;
  });
}

/**
 * Retorna as tarefas ativas disponíveis para vincular ao timer Pomo:
 * não concluídas, não deletadas, ordenadas por prazo e ordem manual crescente.
 */
export function getLinkableTasks(tasks: PomoTask[]): PomoTask[] {
  return sortActiveTasks(tasks.filter((t) => !t.done && !t.deleted));
}

/** Retorna tarefas ativas atrasadas ou com prazo para hoje, ordenadas por prioridade. */
export function getTodayAndOverdueTasks(tasks: PomoTask[], now: Date = new Date()): PomoTask[] {
  const todayKey = toDateKey(now);
  return sortActiveTasks(
    tasks.filter((t) => !t.done && !t.deleted && isValidTaskDate(t.dueDate) && t.dueDate <= todayKey)
  );
}

/**
 * Valida e normaliza dados brutos de uma tarefa (vindos do storage local ou Firestore).
 * Retorna null se dados essenciais forem inválidos.
 */
export function normalizeTask(raw: unknown): PomoTask | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  if (typeof r.id !== 'string' || !r.id.trim() || r.id.length > 100) return null;
  if (typeof r.title !== 'string' || !r.title.trim()) return null;

  const title = r.title.trim().slice(0, MAX_TASK_TITLE_LENGTH);
  const notes =
    typeof r.notes === 'string' && r.notes.trim()
      ? r.notes.trim().slice(0, MAX_TASK_NOTES_LENGTH)
      : undefined;
  const dueDate = isValidTaskDate(r.dueDate) ? r.dueDate : undefined;
  const dueTime = dueDate && isValidTaskTime(r.dueTime) ? r.dueTime : undefined;

  const estimatedPomos = clampPomos(typeof r.estimatedPomos === 'number' ? r.estimatedPomos : DEFAULT_TASK_POMOS);
  const done = Boolean(r.done);
  const doneAt = typeof r.doneAt === 'number' && Number.isFinite(r.doneAt) && r.doneAt >= 0 ? r.doneAt : undefined;

  const now = Date.now();
  const createdAt = typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) && r.createdAt >= 0 ? r.createdAt : now;
  const updatedAt = typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) && r.updatedAt >= 0 ? r.updatedAt : createdAt;
  const order = typeof r.order === 'number' && Number.isFinite(r.order) ? r.order : 0;
  const deleted = Boolean(r.deleted);

  let google: PomoTask['google'] = undefined;
  if (r.google && typeof r.google === 'object') {
    const g = r.google as Record<string, unknown>;
    if (
      typeof g.listId === 'string' &&
      g.listId.trim() &&
      typeof g.taskId === 'string' &&
      g.taskId.trim() &&
      typeof g.updated === 'string' &&
      g.updated.trim()
    ) {
      google = {
        listId: g.listId.trim().slice(0, 100),
        taskId: g.taskId.trim().slice(0, 100),
        updated: g.updated.trim().slice(0, 50)
      };
    }
  }

  const task: PomoTask = {
    id: r.id.trim(),
    title,
    estimatedPomos,
    done,
    createdAt,
    updatedAt,
    order,
    ...(notes ? { notes } : {}),
    ...(dueDate ? { dueDate } : {}),
    ...(dueTime ? { dueTime } : {}),
    ...(doneAt !== undefined ? { doneAt } : {}),
    ...(deleted ? { deleted: true } : {}),
    ...(google ? { google } : {})
  };

  return task;
}

/**
 * Cria uma nova tarefa com defaults consistentes.
 */
export function createPomoTask(params: {
  title: string;
  estimatedPomos?: number;
  notes?: string;
  order?: number;
  dueDate?: string;
  dueTime?: string;
}): PomoTask {
  const now = Date.now();
  const id = `task-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const title = params.title.trim().slice(0, MAX_TASK_TITLE_LENGTH);
  const notes = params.notes?.trim() ? params.notes.trim().slice(0, MAX_TASK_NOTES_LENGTH) : undefined;
  const dueDate = isValidTaskDate(params.dueDate) ? params.dueDate : undefined;
  const dueTime = dueDate && isValidTaskTime(params.dueTime) ? params.dueTime : undefined;
  const estimatedPomos = clampPomos(params.estimatedPomos ?? DEFAULT_TASK_POMOS);

  return {
    id,
    title,
    estimatedPomos,
    done: false,
    createdAt: now,
    updatedAt: now,
    order: params.order ?? 0,
    ...(notes ? { notes } : {}),
    ...(dueDate ? { dueDate } : {}),
    ...(dueTime ? { dueTime } : {})
  };
}

/**
 * Converte uma PomoTask em objeto plano seguro para o Firestore,
 * removendo estritamente qualquer chave cujo valor seja undefined
 * (inclusive em objetos aninhados, como google).
 * O Firestore rejeita chamadas a setDoc/updateDoc que contenham campos com valor undefined.
 */
export function toFirestoreTask(task: PomoTask): Record<string, unknown> {
  const clean = (val: unknown): unknown => {
    if (val === null || typeof val !== 'object') {
      return val;
    }
    if (Array.isArray(val)) {
      return val.map(clean);
    }
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(val as Record<string, unknown>)) {
      if (value !== undefined) {
        result[key] = clean(value);
      }
    }
    return result;
  };

  return clean(task) as Record<string, unknown>;
}

export type TaskEditableFields = Partial<
  Pick<PomoTask, 'title' | 'notes' | 'estimatedPomos' | 'dueDate' | 'dueTime'>
>;

/**
 * Aplica alterações editáveis a uma tarefa existente, normalizando campos,
 * garantindo que `dueTime` só exista junto com `dueDate`, e atualizando `updatedAt`.
 */
export function applyTaskUpdate(
  existing: PomoTask,
  updates: TaskEditableFields,
  nowMs: number = Date.now()
): PomoTask {
  const cleanNotes =
    updates.notes !== undefined ? updates.notes.trim().slice(0, MAX_TASK_NOTES_LENGTH) : undefined;
  const nextDueDate =
    'dueDate' in updates
      ? isValidTaskDate(updates.dueDate)
        ? updates.dueDate
        : undefined
      : existing.dueDate;
  const rawDueTime = 'dueTime' in updates ? updates.dueTime : existing.dueTime;
  const nextDueTime = nextDueDate && isValidTaskTime(rawDueTime) ? rawDueTime : undefined;

  const {
    notes: _prevNotes,
    dueDate: _prevDueDate,
    dueTime: _prevDueTime,
    ...baseExisting
  } = existing;

  return {
    ...baseExisting,
    ...(updates.title !== undefined ? { title: updates.title.trim().slice(0, MAX_TASK_TITLE_LENGTH) } : {}),
    ...(updates.notes !== undefined
      ? cleanNotes
        ? { notes: cleanNotes }
        : {}
      : existing.notes
        ? { notes: existing.notes }
        : {}),
    ...(nextDueDate ? { dueDate: nextDueDate } : {}),
    ...(nextDueTime ? { dueTime: nextDueTime } : {}),
    ...(updates.estimatedPomos !== undefined
      ? { estimatedPomos: clampPomos(updates.estimatedPomos) }
      : {}),
    updatedAt: nowMs
  };
}

/**
 * Marca uma tarefa como excluída usando tombstone (`deleted: true`),
 * preservando os demais campos para propagação na sincronização com o Google Tasks.
 */
export function markTaskDeleted(existing: PomoTask, nowMs: number = Date.now()): PomoTask {
  return {
    ...existing,
    deleted: true,
    updatedAt: nowMs
  };
}

/**
 * Define o estado de conclusão da tarefa (`done` + `doneAt` quando concluída),
 * atualizando `updatedAt` para merge last-writer-wins.
 */
export function setTaskDone(existing: PomoTask, done: boolean, nowMs: number = Date.now()): PomoTask {
  const { doneAt: _prevDoneAt, ...baseExisting } = existing;
  return {
    ...baseExisting,
    done,
    ...(done ? { doneAt: nowMs } : {}),
    updatedAt: nowMs
  };
}
