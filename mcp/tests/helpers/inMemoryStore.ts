import type { Goal } from '@/types/goal';
import type { GracesMap, Habit, LogsMap, PomoSession, PomoTask, ProgressMap, SlipsMap } from '@/types/habit';
import { normalizeGoal, toFirestoreGoal } from '@/lib/goals';
import type { MonoHabitsStore, UserSnapshot } from '../../src/store.js';

export class InMemoryStore implements MonoHabitsStore {
  habits = new Map<string, Habit>();
  logs: LogsMap = {};
  progress: ProgressMap = {};
  graces: GracesMap = {};
  slips: SlipsMap = {};
  pomoSessions: PomoSession[] = [];
  tasks = new Map<string, PomoTask>();
  goals = new Map<string, Goal>();

  async loadSnapshot(): Promise<UserSnapshot> {
    return {
      habits: [...this.habits.values()].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
      logs: structuredClone(this.logs),
      progress: structuredClone(this.progress),
      graces: structuredClone(this.graces),
      slips: structuredClone(this.slips),
      pomoSessions: [...this.pomoSessions].sort((a, b) => b.startedAt - a.startedAt),
      tasks: [...this.tasks.values()].map((t) => structuredClone(t)),
      goals: [...this.goals.values()]
        .map((g) => normalizeGoal(toFirestoreGoal(g)))
        .filter((g): g is Goal => g !== null)
        .sort((a, b) => b.createdAt - a.createdAt)
    };
  }

  async getHabit(habitId: string): Promise<Habit | null> {
    const h = this.habits.get(habitId);
    return h ? structuredClone(h) : null;
  }

  async saveHabit(habit: Habit): Promise<void> {
    this.habits.set(habit.id, structuredClone(habit));
  }

  async getLog(dateKey: string): Promise<string[]> {
    return [...(this.logs[dateKey] ?? [])];
  }

  async saveLog(dateKey: string, completedHabitIds: string[]): Promise<void> {
    this.logs[dateKey] = [...completedHabitIds];
  }

  async getDayProgress(dateKey: string): Promise<Record<string, number>> {
    return { ...(this.progress[dateKey] ?? {}) };
  }

  async saveDayProgress(dateKey: string, values: Record<string, number>): Promise<void> {
    if (Object.keys(values).length > 0) this.progress[dateKey] = { ...values };
    else delete this.progress[dateKey];
  }

  async getDayList(col: 'graces' | 'slips', dateKey: string): Promise<string[]> {
    return [...(this[col][dateKey] ?? [])];
  }

  async saveDayList(col: 'graces' | 'slips', dateKey: string, habitIds: string[]): Promise<void> {
    if (habitIds.length > 0) this[col][dateKey] = [...habitIds];
    else delete this[col][dateKey];
  }

  async getTask(taskId: string): Promise<PomoTask | null> {
    const t = this.tasks.get(taskId);
    return t ? structuredClone(t) : null;
  }

  async saveTask(task: PomoTask): Promise<void> {
    this.tasks.set(task.id, structuredClone(task));
  }

  async listAllTasks(): Promise<PomoTask[]> {
    return [...this.tasks.values()].map((t) => structuredClone(t));
  }

  async listPomoSessions(): Promise<PomoSession[]> {
    return [...this.pomoSessions].sort((a, b) => b.startedAt - a.startedAt);
  }

  async getGoal(goalId: string): Promise<Goal | null> {
    const g = this.goals.get(goalId);
    return g ? normalizeGoal(toFirestoreGoal(g)) : null;
  }

  async saveGoal(goal: Goal): Promise<void> {
    const clean = toFirestoreGoal(goal);
    const normalized = normalizeGoal(clean);
    if (!normalized) {
      throw new Error('Meta inválida ao salvar no store em memória.');
    }
    this.goals.set(normalized.id, normalized);
  }
}
