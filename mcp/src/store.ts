import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  type Firestore
} from 'firebase/firestore';
import { type Goal } from '@/types/goal';
import {
  type GracesMap,
  type Habit,
  type LogsMap,
  type PomoSession,
  type PomoTask,
  type ProgressMap,
  type SlipsMap
} from '@/types/habit';
import { sanitizeProgress } from '@/lib/amountGoals';
import { sanitizeSlips } from '@/lib/avoid';
import { normalizeGoal, toFirestoreGoal } from '@/lib/goals';
import { sanitizeGraces } from '@/lib/graces';
import { normalizeTask, toFirestoreTask } from '@/lib/tasks';
import { APP_ID } from './config.js';
import { ensureAuthenticated } from './firebaseClient.js';

export interface UserSnapshot {
  habits: Habit[];
  logs: LogsMap;
  progress: ProgressMap;
  graces: GracesMap;
  slips: SlipsMap;
  pomoSessions: PomoSession[];
  tasks: PomoTask[];
  goals: Goal[];
}

export interface MonoHabitsStore {
  loadSnapshot(): Promise<UserSnapshot>;
  getHabit(habitId: string): Promise<Habit | null>;
  saveHabit(habit: Habit): Promise<void>;
  getLog(dateKey: string): Promise<string[]>;
  saveLog(dateKey: string, completedHabitIds: string[], updatedAt?: number): Promise<void>;
  getDayProgress(dateKey: string): Promise<Record<string, number>>;
  saveDayProgress(dateKey: string, values: Record<string, number>, updatedAt?: number): Promise<void>;
  getDayList(col: 'graces' | 'slips', dateKey: string): Promise<string[]>;
  saveDayList(col: 'graces' | 'slips', dateKey: string, habitIds: string[], updatedAt?: number): Promise<void>;
  getTask(taskId: string): Promise<PomoTask | null>;
  saveTask(task: PomoTask): Promise<void>;
  listAllTasks(): Promise<PomoTask[]>;
  listPomoSessions(): Promise<PomoSession[]>;
  getGoal(goalId: string): Promise<Goal | null>;
  saveGoal(goal: Goal): Promise<void>;
}

function userCol(db: Firestore, uid: string, colName: string) {
  return collection(db, 'artifacts', APP_ID, 'users', uid, colName);
}

function userDoc(db: Firestore, uid: string, colName: string, docId: string) {
  return doc(db, 'artifacts', APP_ID, 'users', uid, colName, docId);
}

export class FirestoreStore implements MonoHabitsStore {
  constructor(private readonly getSession: () => Promise<{ db: Firestore; uid: string }>) {}

  async loadSnapshot(): Promise<UserSnapshot> {
    const { db, uid } = await this.getSession();
    const [habitsSnap, logsSnap, progressSnap, gracesSnap, slipsSnap, pomoSnap, tasksSnap, goalsSnap] =
      await Promise.all([
        getDocs(userCol(db, uid, 'habits')),
        getDocs(userCol(db, uid, 'logs')),
        getDocs(userCol(db, uid, 'progress')),
        getDocs(userCol(db, uid, 'graces')),
        getDocs(userCol(db, uid, 'slips')),
        getDocs(userCol(db, uid, 'pomoSessions')),
        getDocs(userCol(db, uid, 'tasks')),
        getDocs(userCol(db, uid, 'goals'))
      ]);

    const habits = habitsSnap.docs
      .map((d) => d.data() as Habit)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    const logs: LogsMap = {};
    for (const d of logsSnap.docs) {
      const data = d.data() as { completedHabitIds?: unknown };
      if (Array.isArray(data.completedHabitIds)) {
        logs[d.id] = data.completedHabitIds.filter((id): id is string => typeof id === 'string');
      }
    }

    const rawProgress: Record<string, unknown> = {};
    for (const d of progressSnap.docs) {
      const data = d.data() as { values?: unknown };
      if (data.values && typeof data.values === 'object') {
        rawProgress[d.id] = data.values;
      }
    }

    const rawGraces: Record<string, unknown> = {};
    for (const d of gracesSnap.docs) {
      const data = d.data() as { habitIds?: unknown };
      if (Array.isArray(data.habitIds)) {
        rawGraces[d.id] = data.habitIds;
      }
    }

    const rawSlips: Record<string, unknown> = {};
    for (const d of slipsSnap.docs) {
      const data = d.data() as { habitIds?: unknown };
      if (Array.isArray(data.habitIds)) {
        rawSlips[d.id] = data.habitIds;
      }
    }

    const pomoSessions = pomoSnap.docs
      .map((d) => d.data() as PomoSession)
      .sort((a, b) => b.startedAt - a.startedAt);

    const tasks = tasksSnap.docs
      .map((d) => normalizeTask(d.data()))
      .filter((t): t is PomoTask => t !== null);

    const goals = goalsSnap.docs
      .map((d) => normalizeGoal(d.data()))
      .filter((g): g is Goal => g !== null)
      .sort((a, b) => b.createdAt - a.createdAt);

    return {
      habits,
      logs,
      progress: sanitizeProgress(rawProgress),
      graces: sanitizeGraces(rawGraces),
      slips: sanitizeSlips(rawSlips),
      pomoSessions,
      tasks,
      goals
    };
  }

  async getHabit(habitId: string): Promise<Habit | null> {
    const { db, uid } = await this.getSession();
    const snap = await getDoc(userDoc(db, uid, 'habits', habitId));
    return snap.exists() ? (snap.data() as Habit) : null;
  }

  async saveHabit(habit: Habit): Promise<void> {
    const { db, uid } = await this.getSession();
    await setDoc(userDoc(db, uid, 'habits', habit.id), habit);
  }

  async getLog(dateKey: string): Promise<string[]> {
    const { db, uid } = await this.getSession();
    const snap = await getDoc(userDoc(db, uid, 'logs', dateKey));
    if (!snap.exists()) return [];
    const ids = (snap.data() as { completedHabitIds?: unknown }).completedHabitIds;
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  }

  async saveLog(dateKey: string, completedHabitIds: string[], updatedAt: number = Date.now()): Promise<void> {
    const { db, uid } = await this.getSession();
    await setDoc(userDoc(db, uid, 'logs', dateKey), {
      date: dateKey,
      completedHabitIds,
      updatedAt
    });
  }

  async getDayProgress(dateKey: string): Promise<Record<string, number>> {
    const { db, uid } = await this.getSession();
    const snap = await getDoc(userDoc(db, uid, 'progress', dateKey));
    if (!snap.exists()) return {};
    const values = (snap.data() as { values?: unknown }).values;
    const sanitized = sanitizeProgress({ [dateKey]: values });
    return sanitized[dateKey] ?? {};
  }

  async saveDayProgress(
    dateKey: string,
    values: Record<string, number>,
    updatedAt: number = Date.now()
  ): Promise<void> {
    const { db, uid } = await this.getSession();
    const ref = userDoc(db, uid, 'progress', dateKey);
    if (Object.keys(values).length > 0) {
      await setDoc(ref, { date: dateKey, values, updatedAt });
    } else {
      await deleteDoc(ref);
    }
  }

  async getDayList(col: 'graces' | 'slips', dateKey: string): Promise<string[]> {
    const { db, uid } = await this.getSession();
    const snap = await getDoc(userDoc(db, uid, col, dateKey));
    if (!snap.exists()) return [];
    const ids = (snap.data() as { habitIds?: unknown }).habitIds;
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  }

  async saveDayList(
    col: 'graces' | 'slips',
    dateKey: string,
    habitIds: string[],
    updatedAt: number = Date.now()
  ): Promise<void> {
    const { db, uid } = await this.getSession();
    const ref = userDoc(db, uid, col, dateKey);
    if (habitIds.length > 0) {
      await setDoc(ref, { date: dateKey, habitIds, updatedAt });
    } else {
      await deleteDoc(ref);
    }
  }

  async getTask(taskId: string): Promise<PomoTask | null> {
    const { db, uid } = await this.getSession();
    const snap = await getDoc(userDoc(db, uid, 'tasks', taskId));
    return snap.exists() ? normalizeTask(snap.data()) : null;
  }

  async saveTask(task: PomoTask): Promise<void> {
    const { db, uid } = await this.getSession();
    await setDoc(userDoc(db, uid, 'tasks', task.id), toFirestoreTask(task));
  }

  async listAllTasks(): Promise<PomoTask[]> {
    const { db, uid } = await this.getSession();
    const snap = await getDocs(userCol(db, uid, 'tasks'));
    return snap.docs.map((d) => normalizeTask(d.data())).filter((t): t is PomoTask => t !== null);
  }

  async listPomoSessions(): Promise<PomoSession[]> {
    const { db, uid } = await this.getSession();
    const snap = await getDocs(userCol(db, uid, 'pomoSessions'));
    return snap.docs
      .map((d) => d.data() as PomoSession)
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  async getGoal(goalId: string): Promise<Goal | null> {
    const { db, uid } = await this.getSession();
    const snap = await getDoc(userDoc(db, uid, 'goals', goalId));
    return snap.exists() ? normalizeGoal(snap.data()) : null;
  }

  async saveGoal(goal: Goal): Promise<void> {
    const { db, uid } = await this.getSession();
    await setDoc(userDoc(db, uid, 'goals', goal.id), toFirestoreGoal(goal));
  }
}

export function createLiveFirestoreStore(): FirestoreStore {
  return new FirestoreStore(async () => {
    const ctx = await ensureAuthenticated();
    return { db: ctx.db, uid: ctx.uid };
  });
}
