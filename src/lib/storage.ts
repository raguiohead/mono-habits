import { sanitizeMilestonesSeen, type MilestonesSeen } from './milestones';
import { sanitizeMonolithSeen } from './monolith';
import { type Habit, type LogsMap, type ProgressMap, type GracesMap, type SlipsMap, type PomoSession, type PomoKind, type PomoTask } from '@/types/habit';
import { type Goal } from '@/types/goal';
import { sanitizeProgress, withNormalizedAmountGoal } from './amountGoals';
import { normalizeGoal, sanitizePendingGoalOps, type PendingGoalOps } from './goals';
import { sanitizeSlips } from './avoid';
import { sanitizeLockConfig, type LockConfig } from './lock';
import { sanitizeGraces } from './graces';
import { DEFAULT_DURATIONS, clampMinutes, type PomoDurations } from './pomo';
import { DEFAULT_SETTINGS, sanitizeSettings, type AppSettings, type ThemePref } from './settings';
import { withSanitizedCover } from './covers';
import { withSanitizedReminderTime } from './habitReminders';
import { pruneDismissals, type GoalDismissals } from './pomoGoals';
import { normalizeTask } from './tasks';
import {
  sanitizeCalendarEvents,
  sanitizeCalendarIds,
  type GoogleCalendarEvent,
  type GoogleCalendarSummary
} from './googleCalendarApi';

const HABITS_STORAGE_KEY = 'mono_habits_data_v1';
const LOGS_STORAGE_KEY = 'mono_habits_logs_v1';
const PROGRESS_STORAGE_KEY = 'mono_habits_progress_v1';
const THEME_STORAGE_KEY = 'mono_habits_theme_v1';
const SETTINGS_STORAGE_KEY = 'mono_habits_settings_v1';
const WELCOME_KEY = 'mono_habits_welcome_v1';
const REMINDER_SENT_KEY = 'mono_habits_reminder_sent_v1';
const REMINDER_SCHEDULED_TODAY_KEY = 'mono_habits_reminder_sched_v1';
const HABIT_REMINDER_IDS_KEY = 'mono_habits_habit_reminders_v1';
const HABIT_REMINDER_SENT_KEY = 'mono_habits_habit_reminders_sent_v1';
const MILESTONES_SEEN_KEY = 'mono_habits_milestones_seen_v1';
const MONOLITH_SEEN_KEY = 'mono_habits_monolith_seen_v1';
const DAY_COMPLETE_KEY = 'mono_habits_day_complete_v1';
const GOAL_DISMISSED_KEY = 'mono_habits_goal_dismissed_v1';
const GRACES_STORAGE_KEY = 'mono_habits_graces_v1';
const SLIPS_STORAGE_KEY = 'mono_habits_slips_v1';
const LOCK_STORAGE_KEY = 'mono_habits_lock_v1';
const LAST_SYNCED_UID_KEY = 'mono_habits_last_uid_v1';
const TASKS_STORAGE_KEY = 'mono_habits_tasks_v1';
const GOALS_STORAGE_KEY = 'mono_habits_goals_v1';
const GOALS_PENDING_KEY = 'mono_habits_goals_pending_v1';
const GOALS_MIGRATED_PREFIX = 'mono_goals_migrated_';
const CALENDAR_STORAGE_KEY = 'mono_habits_calendar_v1';
const REPLAN_DISMISSED_KEY = 'mono_habits_replan_dismissed_v1';

export const DEFAULT_HABITS: Habit[] = [
  {
    id: 'habit-1',
    title: 'Ler 20 páginas de um livro',
    category: 'Intelecto',
    icon: 'book',
    hideTitle: false,
    frequency: [0, 1, 2, 3, 4, 5, 6],
    archived: false,
    createdAt: Date.now() - 86400000 * 14
  },
  {
    id: 'habit-2',
    title: 'Treino de força / Mobilidade',
    category: 'Saúde',
    icon: 'dumbbell',
    hideTitle: false,
    frequency: [1, 2, 3, 4, 5],
    archived: false,
    createdAt: Date.now() - 86400000 * 14
  },
  {
    id: 'habit-3',
    title: 'Beber 3L de água',
    category: 'Saúde',
    icon: 'droplets',
    hideTitle: false,
    frequency: [0, 1, 2, 3, 4, 5, 6],
    archived: false,
    createdAt: Date.now() - 86400000 * 14
  },
  {
    id: 'habit-4',
    title: 'Sessão de foco profundo (90 min)',
    category: 'Trabalho',
    icon: 'target',
    hideTitle: false,
    frequency: [1, 2, 3, 4, 5],
    archived: false,
    createdAt: Date.now() - 86400000 * 14
  }
];

export function getStoredThemePref(): ThemePref {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'dark' || val === 'light' || val === 'system') return val;
    return 'system';
  } catch {
    return 'system';
  }
}

export function setStoredThemePref(pref: ThemePref): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch (e) {
    console.warn('Falha ao salvar tema no localStorage', e);
  }
}

export function getStoredTheme(): boolean {
  try {
    const pref = getStoredThemePref();
    if (pref === 'dark') return true;
    if (pref === 'light') return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return true; // Padrão dark mode
  }
}

export function setStoredTheme(isDark: boolean): void {
  setStoredThemePref(isDark ? 'dark' : 'light');
}

export function loadLocalHabits(): Habit[] {
  try {
    const raw = localStorage.getItem(HABITS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((h) => withNormalizedAmountGoal(withSanitizedReminderTime(withSanitizedCover(h)))) : [];
  } catch (error) {
    console.error('Falha ao carregar hábitos do localStorage:', error);
    return [];
  }
}

/** Retorna false quando não coube (ex.: QuotaExceededError); o valor anterior permanece intacto */
export function saveLocalHabits(habits: Habit[]): boolean {
  try {
    localStorage.setItem(HABITS_STORAGE_KEY, JSON.stringify(habits));
    return true;
  } catch (error) {
    console.error('Falha ao salvar hábitos no localStorage:', error);
    return false;
  }
}

export function loadLocalLogs(): LogsMap {
  try {
    const raw = localStorage.getItem(LOGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    console.error('Falha ao carregar logs do localStorage:', error);
    return {};
  }
}

export function saveLocalLogs(logs: LogsMap): void {
  try {
    localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(logs));
  } catch (error) {
    console.error('Falha ao salvar logs no localStorage:', error);
  }
}

// ---------- Progresso de quantidade/tempo ----------

export function loadLocalProgress(): ProgressMap {
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    return raw ? sanitizeProgress(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function saveLocalProgress(progress: ProgressMap): void {
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
  } catch (error) {
    console.error('Falha ao salvar progresso no localStorage:', error);
  }
}

// ---------- Bloqueio do app (PIN / biometria) ----------

/** Fica só neste aparelho e NÃO entra na exportação: guarda hash+sal do PIN, nunca o PIN */
export function loadLockConfig(): LockConfig {
  try {
    const raw = localStorage.getItem(LOCK_STORAGE_KEY);
    return sanitizeLockConfig(raw ? JSON.parse(raw) : null);
  } catch {
    return sanitizeLockConfig(null);
  }
}

export function saveLockConfig(config: LockConfig): void {
  try {
    localStorage.setItem(LOCK_STORAGE_KEY, JSON.stringify(config));
  } catch (error) {
    console.error('Falha ao salvar o bloqueio no localStorage:', error);
  }
}

// ---------- Escorregões (hábitos a evitar) ----------

export function loadLocalSlips(): SlipsMap {
  try {
    const raw = localStorage.getItem(SLIPS_STORAGE_KEY);
    return raw ? sanitizeSlips(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function saveLocalSlips(slips: SlipsMap): void {
  try {
    localStorage.setItem(SLIPS_STORAGE_KEY, JSON.stringify(slips));
  } catch (error) {
    console.error('Falha ao salvar escorregões no localStorage:', error);
  }
}

// ---------- Dias de graça ----------

export function loadLocalGraces(): GracesMap {
  try {
    const raw = localStorage.getItem(GRACES_STORAGE_KEY);
    return raw ? sanitizeGraces(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function saveLocalGraces(graces: GracesMap): void {
  try {
    localStorage.setItem(GRACES_STORAGE_KEY, JSON.stringify(graces));
  } catch (error) {
    console.error('Falha ao salvar dias de graça no localStorage:', error);
  }
}

// ---------- Metas do Pomo ----------

/** Hábitos desmarcados manualmente no dia: o Pomo não os remarca automaticamente (só neste aparelho) */
export function loadGoalDismissals(): GoalDismissals {
  try {
    const raw = localStorage.getItem(GOAL_DISMISSED_KEY);
    return raw ? pruneDismissals(JSON.parse(raw), new Date()) : {};
  } catch {
    return {};
  }
}

export function saveGoalDismissals(map: GoalDismissals): void {
  try {
    localStorage.setItem(GOAL_DISMISSED_KEY, JSON.stringify(map));
  } catch (error) {
    console.warn('Falha ao salvar desmarcações de meta do Pomo', error);
  }
}

// ---------- Tarefas do Pomo ----------

export function loadLocalTasks(): PomoTask[] {
  try {
    const raw = localStorage.getItem(TASKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeTask).filter((t): t is PomoTask => t !== null);
  } catch (error) {
    console.error('Falha ao carregar tarefas do localStorage:', error);
    return [];
  }
}

export function saveLocalTasks(tasks: PomoTask[]): void {
  try {
    localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(tasks));
  } catch (error) {
    console.error('Falha ao salvar tarefas no localStorage:', error);
  }
}

// ---------- Metas de longo prazo ----------

export function loadLocalGoals(): Goal[] {
  try {
    const raw = localStorage.getItem(GOALS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeGoal).filter((g): g is Goal => g !== null);
  } catch (error) {
    console.error('Falha ao carregar metas do localStorage:', error);
    return [];
  }
}

/** Retorna false quando não coube no localStorage (ex.: QuotaExceededError) */
export function saveLocalGoals(goals: Goal[]): boolean {
  try {
    localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(goals));
    return true;
  } catch (error) {
    console.error('Falha ao salvar metas no localStorage:', error);
    return false;
  }
}

export function loadGoalsPendingOps(): PendingGoalOps {
  try {
    const raw = localStorage.getItem(GOALS_PENDING_KEY);
    return raw ? sanitizePendingGoalOps(JSON.parse(raw)) : { upserts: {}, deletes: {} };
  } catch {
    return { upserts: {}, deletes: {} };
  }
}

export function saveGoalsPendingOps(ops: PendingGoalOps): void {
  try {
    if (Object.keys(ops.upserts).length === 0 && Object.keys(ops.deletes).length === 0) {
      localStorage.removeItem(GOALS_PENDING_KEY);
    } else {
      localStorage.setItem(GOALS_PENDING_KEY, JSON.stringify(ops));
    }
  } catch {
    /* ignora falha de storage */
  }
}

export function hasGoalsMigrated(uid: string): boolean {
  try {
    return localStorage.getItem(`${GOALS_MIGRATED_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

export function setGoalsMigrated(uid: string, migrated: boolean): void {
  try {
    const key = `${GOALS_MIGRATED_PREFIX}${uid}`;
    if (migrated) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    /* ignora falha de storage */
  }
}

function clearGoalsMigrationFlags(): void {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(GOALS_MIGRATED_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignora falha de storage */
  }
}

// ---------- Pomodoro ----------

const POMO_SESSIONS_KEY = 'mono_habits_pomo_sessions_v1';
const POMO_SETTINGS_KEY = 'mono_habits_pomo_settings_v1';
const POMO_TIMER_KEY = 'mono_habits_pomo_timer_v1';

export function loadLocalPomoSessions(): PomoSession[] {
  try {
    const raw = localStorage.getItem(POMO_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('Falha ao carregar sessões Pomo do localStorage:', error);
    return [];
  }
}

export function saveLocalPomoSessions(sessions: PomoSession[]): void {
  try {
    localStorage.setItem(POMO_SESSIONS_KEY, JSON.stringify(sessions));
  } catch (error) {
    console.error('Falha ao salvar sessões Pomo no localStorage:', error);
  }
}

export interface PomoSettings {
  durations: PomoDurations;
  cycleCount: number;
  kind: PomoKind;
  lastHabitId?: string; // último hábito vinculado a um foco (ausente = sem vínculo)
  lastTaskId?: string; // última tarefa vinculada a um foco (ausente = sem vínculo)
}

export function loadPomoSettings(): PomoSettings {
  const fallback: PomoSettings = { durations: { ...DEFAULT_DURATIONS }, cycleCount: 0, kind: 'focus' };
  try {
    const raw = localStorage.getItem(POMO_SETTINGS_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw);
    return {
      durations: {
        focus: clampMinutes(p?.durations?.focus ?? DEFAULT_DURATIONS.focus),
        short: clampMinutes(p?.durations?.short ?? DEFAULT_DURATIONS.short),
        long: clampMinutes(p?.durations?.long ?? DEFAULT_DURATIONS.long)
      },
      cycleCount: Number.isInteger(p?.cycleCount) ? p.cycleCount : 0,
      kind: ['focus', 'short', 'long'].includes(p?.kind) ? p.kind : 'focus',
      ...(typeof p?.lastHabitId === 'string' && p.lastHabitId ? { lastHabitId: p.lastHabitId } : {}),
      ...(typeof p?.lastTaskId === 'string' && p.lastTaskId ? { lastTaskId: p.lastTaskId } : {})
    };
  } catch {
    return fallback;
  }
}

export function savePomoSettings(settings: PomoSettings): void {
  try {
    localStorage.setItem(POMO_SETTINGS_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('Falha ao salvar configurações do Pomo', error);
  }
}

/** Timer em andamento: guardado por timestamps para sobreviver a recarga/segundo plano */
export interface PomoTimerState {
  kind: PomoKind;
  habitId?: string; // hábito vinculado a este foco
  taskId?: string; // tarefa vinculada a este foco
  plannedMs: number;
  startedAt: number;
  status: 'running' | 'paused';
  endsAt: number; // válido quando running
  remainingMs: number; // válido quando paused
}

export function loadPomoTimer(): PomoTimerState | null {
  try {
    const raw = localStorage.getItem(POMO_TIMER_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || !['focus', 'short', 'long'].includes(p.kind)) return null;
    if (p.status !== 'running' && p.status !== 'paused') return null;
    return p as PomoTimerState;
  } catch {
    return null;
  }
}

export function savePomoTimer(timer: PomoTimerState | null): void {
  try {
    if (timer) localStorage.setItem(POMO_TIMER_KEY, JSON.stringify(timer));
    else localStorage.removeItem(POMO_TIMER_KEY);
  } catch (error) {
    console.warn('Falha ao salvar estado do timer Pomo', error);
  }
}

// ---------- Configurações do app ----------

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    return sanitizeSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('Falha ao salvar configurações', error);
  }
}

/** Data (YYYY-MM-DD) do último lembrete enviado, para não repetir no mesmo dia */
export function getLastReminderKey(): string | null {
  try {
    return localStorage.getItem(REMINDER_SENT_KEY);
  } catch {
    return null;
  }
}

export function setLastReminderKey(key: string): void {
  try {
    localStorage.setItem(REMINDER_SENT_KEY, key);
  } catch {
    /* sem armazenamento */
  }
}

/** Registro do lembrete nativo agendado para hoje (`{ dateKey, time }`), evitando disparo duplicado após o horário */
export function getScheduledTodayReminder(): { dateKey: string; time: string } | null {
  try {
    const raw = localStorage.getItem(REMINDER_SCHEDULED_TODAY_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as { dateKey?: unknown; time?: unknown };
    if (typeof p?.dateKey === 'string' && typeof p?.time === 'string') {
      return { dateKey: p.dateKey, time: p.time };
    }
    return null;
  } catch {
    return null;
  }
}

export function setScheduledTodayReminder(entry: { dateKey: string; time: string } | null): void {
  try {
    if (entry) {
      localStorage.setItem(REMINDER_SCHEDULED_TODAY_KEY, JSON.stringify(entry));
    } else {
      localStorage.removeItem(REMINDER_SCHEDULED_TODAY_KEY);
    }
  } catch {
    /* sem armazenamento */
  }
}

/** IDs nativos (3000–3999) atualmente agendados para lembretes individuais por hábito */
export function getScheduledHabitReminderIds(): number[] {
  try {
    const raw = localStorage.getItem(HABIT_REMINDER_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is number => typeof id === 'number' && Number.isInteger(id));
  } catch {
    return [];
  }
}

export function setScheduledHabitReminderIds(ids: number[]): void {
  try {
    if (ids.length > 0) {
      localStorage.setItem(HABIT_REMINDER_IDS_KEY, JSON.stringify(ids));
    } else {
      localStorage.removeItem(HABIT_REMINDER_IDS_KEY);
    }
  } catch {
    /* sem armazenamento */
  }
}

/** Mapa (habitId -> 'YYYY-MM-DD|HH:MM') de lembretes individuais já enviados na web no dia atual */
export function getHabitRemindersSent(todayKey: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(HABIT_REMINDER_SENT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const prefix = `${todayKey}|`;
    const pruned: Record<string, string> = {};
    for (const [habitId, token] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof token === 'string' && token.startsWith(prefix)) {
        pruned[habitId] = token;
      }
    }
    return pruned;
  } catch {
    return {};
  }
}

export function setHabitRemindersSent(map: Record<string, string>): void {
  try {
    if (Object.keys(map).length > 0) {
      localStorage.setItem(HABIT_REMINDER_SENT_KEY, JSON.stringify(map));
    } else {
      localStorage.removeItem(HABIT_REMINDER_SENT_KEY);
    }
  } catch {
    /* sem armazenamento */
  }
}

// ---------- Exportação e limpeza (gestão de conta) ----------

/** Dados do usuário (hábitos, check-ins, Pomo) para exportação em JSON */
export function exportLocalData() {
  return {
    app: 'MONO // HABITS',
    exportedAt: new Date().toISOString(),
    habits: loadLocalHabits(),
    logs: loadLocalLogs(),
    progress: loadLocalProgress(),
    graces: loadLocalGraces(),
    slips: loadLocalSlips(),
    tasks: loadLocalTasks(),
    goals: loadLocalGoals(),
    pomoSessions: loadLocalPomoSessions(),
    pomoSettings: loadPomoSettings(),
    settings: loadSettings()
  };
}

/** Apaga hábitos, check-ins, Pomo e lembretes do navegador. Mantém tema e configurações. */
/** Data (YYYY-MM-DD) da última transição de "dia completo", para tocar no máximo uma vez por dia */
export function getLastDayCompleteKey(): string | null {
  try {
    return localStorage.getItem(DAY_COMPLETE_KEY);
  } catch {
    return null;
  }
}

export function setLastDayCompleteKey(key: string): void {
  try {
    localStorage.setItem(DAY_COMPLETE_KEY, key);
  } catch {
    /* sem armazenamento */
  }
}

/** Marcos de ofensiva já avisados neste dispositivo; null = ainda não semeado (primeira execução) */
export function loadMilestonesSeen(): MilestonesSeen | null {
  try {
    const raw = localStorage.getItem(MILESTONES_SEEN_KEY);
    return raw ? sanitizeMilestonesSeen(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveMilestonesSeen(seen: MilestonesSeen): void {
  try {
    localStorage.setItem(MILESTONES_SEEN_KEY, JSON.stringify(seen));
  } catch {
    /* sem armazenamento */
  }
}

/** Último nível do Monólito já visto neste dispositivo; null = ainda não semeado */
export function loadMonolithSeen(): number | null {
  try {
    const raw = localStorage.getItem(MONOLITH_SEEN_KEY);
    return raw !== null ? sanitizeMonolithSeen(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveMonolithSeen(level: number): void {
  try {
    const safe = sanitizeMonolithSeen(level);
    if (safe !== null) {
      localStorage.setItem(MONOLITH_SEEN_KEY, JSON.stringify(safe));
    }
  } catch {
    /* sem armazenamento */
  }
}

/** Último uid sincronizado com a nuvem neste aparelho (evita misturar dados locais de outra conta) */
export function getLastSyncedUid(): string | null {
  try {
    const val = localStorage.getItem(LAST_SYNCED_UID_KEY);
    return val && val.trim() ? val : null;
  } catch {
    return null;
  }
}

export function setLastSyncedUid(uid: string | null): void {
  try {
    if (uid) localStorage.setItem(LAST_SYNCED_UID_KEY, uid);
    else localStorage.removeItem(LAST_SYNCED_UID_KEY);
  } catch {
    /* sem armazenamento */
  }
}

/**
 * Limpa apenas os dados sincronizáveis de uma conta anterior ao trocar de conta no mesmo aparelho
 * (mantém tema, configurações e bloqueio por PIN).
 */
export function clearLocalAccountData(): void {
  try {
    [
      HABITS_STORAGE_KEY,
      LOGS_STORAGE_KEY,
      PROGRESS_STORAGE_KEY,
      GRACES_STORAGE_KEY,
      SLIPS_STORAGE_KEY,
      TASKS_STORAGE_KEY,
      GOALS_STORAGE_KEY,
      GOALS_PENDING_KEY,
      CALENDAR_STORAGE_KEY,
      POMO_SESSIONS_KEY,
      REMINDER_SENT_KEY,
      REMINDER_SCHEDULED_TODAY_KEY,
      HABIT_REMINDER_SENT_KEY,
      DAY_COMPLETE_KEY,
      MILESTONES_SEEN_KEY,
      MONOLITH_SEEN_KEY,
      GOAL_DISMISSED_KEY,
      REPLAN_DISMISSED_KEY
    ].forEach((k) => localStorage.removeItem(k));
    clearGoalsMigrationFlags();
  } catch (error) {
    console.warn('Falha ao limpar dados da conta anterior', error);
  }
}

export interface SyncCollectionsCounts {
  habits: number;
  logs: number;
  progress?: number;
  graces: number;
  slips: number;
  pomoSessions: number;
  tasks?: number;
  goals?: number;
}

/**
 * Regra M1 de migração local → nuvem:
 * - Se o aparelho guarda dados de OUTRO uid (`lastSyncedUid !== null && lastSyncedUid !== currentUid`),
 *   nunca migra e descarta o espelho local da conta anterior (`discardLocal = true`).
 * - Só migra (`migrate = true`) quando a conta na nuvem está totalmente vazia nas 6 coleções,
 *   há dados locais a enviar e os dados locais eram offline (`lastSyncedUid === null`) ou do próprio `currentUid`.
 */
export function evaluateInitialCloudSync(opts: {
  currentUid: string;
  lastSyncedUid: string | null;
  remoteCounts: SyncCollectionsCounts;
  localCounts: SyncCollectionsCounts;
}): { discardLocal: boolean; migrateLocalToCloud: boolean } {
  const { currentUid, lastSyncedUid, remoteCounts, localCounts } = opts;
  const isDifferentOwner = lastSyncedUid !== null && lastSyncedUid !== currentUid;
  if (isDifferentOwner) {
    return { discardLocal: true, migrateLocalToCloud: false };
  }
  const cloudEmpty =
    remoteCounts.habits === 0 &&
    remoteCounts.logs === 0 &&
    (remoteCounts.progress ?? 0) === 0 &&
    remoteCounts.graces === 0 &&
    remoteCounts.slips === 0 &&
    remoteCounts.pomoSessions === 0 &&
    (remoteCounts.tasks ?? 0) === 0 &&
    (remoteCounts.goals ?? 0) === 0;
  const localHasData =
    localCounts.habits > 0 ||
    localCounts.logs > 0 ||
    (localCounts.progress ?? 0) > 0 ||
    localCounts.graces > 0 ||
    localCounts.slips > 0 ||
    localCounts.pomoSessions > 0 ||
    (localCounts.tasks ?? 0) > 0 ||
    (localCounts.goals ?? 0) > 0;
  return {
    discardLocal: false,
    migrateLocalToCloud: cloudEmpty && localHasData
  };
}

export function clearLocalUserData(): void {
  try {
    [
      HABITS_STORAGE_KEY,
      LOGS_STORAGE_KEY,
      PROGRESS_STORAGE_KEY,
      GRACES_STORAGE_KEY,
      SLIPS_STORAGE_KEY,
      LOCK_STORAGE_KEY, // "apagar dados deste dispositivo" também remove o bloqueio (saída para quem esqueceu o PIN)
      TASKS_STORAGE_KEY,
      GOALS_STORAGE_KEY,
      GOALS_PENDING_KEY,
      CALENDAR_STORAGE_KEY,
      POMO_SESSIONS_KEY,
      POMO_SETTINGS_KEY,
      POMO_TIMER_KEY,
      REMINDER_SENT_KEY,
      REMINDER_SCHEDULED_TODAY_KEY,
      HABIT_REMINDER_SENT_KEY,
      DAY_COMPLETE_KEY,
      MILESTONES_SEEN_KEY,
      MONOLITH_SEEN_KEY,
      GOAL_DISMISSED_KEY,
      REPLAN_DISMISSED_KEY,
      LAST_SYNCED_UID_KEY
    ].forEach((k) => localStorage.removeItem(k));
    clearGoalsMigrationFlags();
  } catch (error) {
    console.warn('Falha ao limpar dados locais', error);
  }
}

// ---------- Boas-vindas / aceite da política ----------

/** Versão da política (data) aceita pelo usuário, ou null se ainda não aceitou */
export function getAcceptedPolicyVersion(): string | null {
  try {
    return localStorage.getItem(WELCOME_KEY);
  } catch {
    return null;
  }
}

export function setAcceptedPolicyVersion(version: string): void {
  try {
    localStorage.setItem(WELCOME_KEY, version);
  } catch {
    /* sem armazenamento: o aviso reaparece na próxima abertura */
  }
}

// ---------- Google Agenda (preferências e cache local do dia de hoje) ----------

export interface StoredCalendarTodayCache {
  dateKey: string;
  events: GoogleCalendarEvent[];
  fetchedAt: number;
}

export interface StoredCalendarState {
  enabled: boolean;
  calendarIds: string[];
  calendars?: GoogleCalendarSummary[];
  updatedAt: number;
  lastSyncAt?: number;
  todayCache?: StoredCalendarTodayCache;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeCalendarsList(raw: unknown): GoogleCalendarSummary[] {
  if (!Array.isArray(raw)) return [];
  const out: GoogleCalendarSummary[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || !r.id.trim() || typeof r.summary !== 'string' || !r.summary.trim()) {
      continue;
    }
    out.push({
      id: r.id.trim(),
      summary: r.summary.trim(),
      ...(typeof r.description === 'string' && r.description.trim() ? { description: r.description.trim() } : {}),
      ...(r.primary === true ? { primary: true } : {}),
      ...(r.selected === true ? { selected: true } : {}),
      ...(typeof r.accessRole === 'string' ? { accessRole: r.accessRole } : {})
    });
  }
  return out;
}

export function loadCalendarState(): StoredCalendarState | null {
  try {
    const raw = localStorage.getItem(CALENDAR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const p = parsed as Record<string, unknown>;
    const enabled = Boolean(p.enabled);
    const calendarIds = sanitizeCalendarIds(p.calendarIds);
    const calendars = Array.isArray(p.calendars) ? sanitizeCalendarsList(p.calendars) : undefined;
    const updatedAt =
      typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) && p.updatedAt >= 0 ? p.updatedAt : 0;
    const lastSyncAt =
      typeof p.lastSyncAt === 'number' && Number.isFinite(p.lastSyncAt) && p.lastSyncAt > 0
        ? p.lastSyncAt
        : undefined;

    let todayCache: StoredCalendarTodayCache | undefined;
    if (p.todayCache && typeof p.todayCache === 'object') {
      const tc = p.todayCache as Record<string, unknown>;
      if (
        typeof tc.dateKey === 'string' &&
        DATE_KEY_RE.test(tc.dateKey) &&
        typeof tc.fetchedAt === 'number' &&
        Number.isFinite(tc.fetchedAt)
      ) {
        todayCache = {
          dateKey: tc.dateKey,
          events: sanitizeCalendarEvents(tc.events),
          fetchedAt: tc.fetchedAt
        };
      }
    }

    return {
      enabled,
      calendarIds,
      ...(calendars ? { calendars } : {}),
      updatedAt,
      ...(lastSyncAt !== undefined ? { lastSyncAt } : {}),
      ...(todayCache ? { todayCache } : {})
    };
  } catch {
    return null;
  }
}

export function saveCalendarState(state: StoredCalendarState): void {
  try {
    const sanitized: StoredCalendarState = {
      enabled: Boolean(state.enabled),
      calendarIds: sanitizeCalendarIds(state.calendarIds),
      ...(state.calendars ? { calendars: sanitizeCalendarsList(state.calendars) } : {}),
      updatedAt: Number.isFinite(state.updatedAt) && state.updatedAt >= 0 ? state.updatedAt : Date.now(),
      ...(state.lastSyncAt !== undefined && Number.isFinite(state.lastSyncAt) && state.lastSyncAt > 0
        ? { lastSyncAt: state.lastSyncAt }
        : {}),
      ...(state.todayCache && DATE_KEY_RE.test(state.todayCache.dateKey)
        ? {
            todayCache: {
              dateKey: state.todayCache.dateKey,
              events: sanitizeCalendarEvents(state.todayCache.events),
              fetchedAt: state.todayCache.fetchedAt
            }
          }
        : {})
    };
    localStorage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(sanitized));
  } catch (error) {
    console.warn('Falha ao salvar preferências do Google Agenda no localStorage:', error);
  }
}

export function clearCalendarState(): void {
  try {
    localStorage.removeItem(CALENDAR_STORAGE_KEY);
  } catch {
    /* ignora falha de storage */
  }
}

// ---------- Replanejar o dia ----------

/** Última data (YYYY-MM-DD) em que o aviso de replanejamento foi dispensado */
export function getReplanDismissedDate(): string | null {
  try {
    const val = localStorage.getItem(REPLAN_DISMISSED_KEY);
    return val && /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : null;
  } catch {
    return null;
  }
}

export function setReplanDismissedDate(dateKey: string | null): void {
  try {
    if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      localStorage.setItem(REPLAN_DISMISSED_KEY, dateKey);
    } else {
      localStorage.removeItem(REPLAN_DISMISSED_KEY);
    }
  } catch {
    /* sem armazenamento */
  }
}
