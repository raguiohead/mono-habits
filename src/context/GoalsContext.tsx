import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type Goal, type GoalCadence, type GoalKind } from '@/types/goal';
import { useHabits } from '@/context/HabitsContext';
import { getLastSyncedUid, loadLocalGoals, saveLocalGoals } from '@/lib/storage';
import {
  MAX_GOAL_CURRENT,
  MIN_GOAL_CURRENT,
  detachHabitFromGoals,
  mergeGoals,
  newGoalId,
  normalizeGoal,
  toFirestoreGoal
} from '@/lib/goals';
import {
  appId,
  collection,
  db,
  deleteDoc,
  doc,
  isFirebaseConfigured,
  onSnapshot,
  setDoc
} from '@/lib/firebase';

export interface CreateGoalInput {
  title: string;
  note?: string;
  habitId?: string;
  kind: GoalKind;
  target?: number;
  unit?: string;
  cadence?: GoalCadence;
  current?: number;
  startDate: string;
  endDate: string;
}

export interface GoalsContextType {
  goals: Goal[];
  activeGoals: Goal[];
  archivedGoals: Goal[];
  /** Erro da última gravação recusada pelo servidor (ou null) */
  syncError: string | null;
  clearSyncError: () => void;
  createGoal: (input: CreateGoalInput) => Promise<Goal | null>;
  saveGoal: (goal: Goal) => Promise<boolean>;
  updateGoal: (goalId: string, updates: Partial<CreateGoalInput>) => Promise<boolean>;
  deleteGoal: (goalId: string) => Promise<boolean>;
  adjustManualGoal: (goalId: string, delta: number, opts?: { discreet?: boolean }) => Promise<void>;
  toggleGoalDone: (goalId: string, opts?: { discreet?: boolean }) => Promise<void>;
  toggleArchiveGoal: (goalId: string) => Promise<void>;
  detachHabit: (habitId: string) => Promise<void>;
  getGoalsForHabit: (habitId: string) => Goal[];
}

const GoalsContext = createContext<GoalsContextType | undefined>(undefined);

export const GoalsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, showToast } = useHabits();
  const userRef = useRef(user);
  userRef.current = user;

  const [goals, setGoals] = useState<Goal[]>(() => loadLocalGoals());
  const goalsRef = useRef<Goal[]>(goals);
  goalsRef.current = goals;

  const [syncError, setSyncError] = useState<string | null>(null);
  const initialSyncedUidRef = useRef<string | null>(null);

  const commitLocal = useCallback(
    (next: Goal[]): boolean => {
      goalsRef.current = next;
      setGoals(next);
      const ok = saveLocalGoals(next);
      if (!ok) {
        showToast('Armazenamento local cheio. Não foi possível salvar a meta.');
      }
      return ok;
    },
    [showToast]
  );

  // Sincronização em tempo real com Firestore (`goals/{goalId}`)
  useEffect(() => {
    if (!user || !db || !isFirebaseConfigured) {
      initialSyncedUidRef.current = null;
      setSyncError(null);
      const local = loadLocalGoals();
      goalsRef.current = local;
      setGoals(local);
      return;
    }

    const activeDb = db;
    const uid = user.uid;
    const lastUid = getLastSyncedUid();
    const isDifferentOwner = lastUid !== null && lastUid !== uid;
    const goalsCol = collection(activeDb, 'artifacts', appId, 'users', uid, 'goals');

    const unsub = onSnapshot(
      goalsCol,
      (snapshot) => {
        const remoteGoals: Goal[] = [];
        snapshot.forEach((snap) => {
          const normalized = normalizeGoal({ id: snap.id, ...snap.data() });
          if (normalized) remoteGoals.push(normalized);
        });

        const removedRemoteIds = new Set<string>();
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'removed') {
            removedRemoteIds.add(change.doc.id);
          }
        });

        // Primeira sincronização deste usuário: mescla metas locais → nuvem sem duplicar nem perder
        if (initialSyncedUidRef.current !== uid) {
          initialSyncedUidRef.current = uid;
          const localGoals = isDifferentOwner ? [] : goalsRef.current;
          const merged = mergeGoals(localGoals, remoteGoals);

          const remoteById = new Map(remoteGoals.map((g) => [g.id, g]));
          const toUpload = merged.filter((g) => {
            const remote = remoteById.get(g.id);
            return !remote || g.updatedAt > remote.updatedAt;
          });

          if (toUpload.length > 0) {
            Promise.all(
              toUpload.map((g) =>
                setDoc(doc(activeDb, 'artifacts', appId, 'users', uid, 'goals', g.id), toFirestoreGoal(g))
              )
            ).catch((err) => {
              console.warn('[Firestore] Falha ao enviar metas locais na entrada da conta:', err);
              const msg = 'Algumas metas locais não puderam ser enviadas para a nuvem.';
              setSyncError(msg);
              showToast(msg);
            });
          }

          commitLocal(merged);
          return;
        }

        const merged = mergeGoals(goalsRef.current, remoteGoals, removedRemoteIds);
        commitLocal(merged);
      },
      (error) => {
        console.warn('[Firestore] Erro ao carregar metas:', error);
        const msg = 'Não foi possível sincronizar as metas com a nuvem.';
        setSyncError(msg);
        showToast(msg);
      }
    );

    return () => {
      unsub();
    };
  }, [user, commitLocal, showToast]);

  const persistGoal = useCallback(
    async (goal: Goal): Promise<boolean> => {
      const next = [...goalsRef.current.filter((g) => g.id !== goal.id), goal].sort(
        (a, b) => b.createdAt - a.createdAt
      );
      commitLocal(next);

      const activeUser = userRef.current;
      if (activeUser && db && isFirebaseConfigured) {
        try {
          const ref = doc(db, 'artifacts', appId, 'users', activeUser.uid, 'goals', goal.id);
          await setDoc(ref, toFirestoreGoal(goal));
          setSyncError(null);
        } catch (err) {
          console.error('[Firestore] Servidor recusou a gravação da meta:', err);
          const msg = 'Não foi possível salvar a meta na nuvem. Ela continua salva neste aparelho.';
          setSyncError(msg);
          showToast(msg);
          return false;
        }
      }
      return true;
    },
    [commitLocal, showToast]
  );

  const createGoal = useCallback(
    async (input: CreateGoalInput): Promise<Goal | null> => {
      const now = Date.now();
      const normalized = normalizeGoal({
        id: newGoalId(),
        title: input.title,
        note: input.note,
        habitId: input.habitId,
        kind: input.kind,
        target: input.target,
        unit: input.unit,
        cadence: input.cadence,
        current: input.kind === 'manual' ? (input.current ?? 0) : undefined,
        startDate: input.startDate,
        endDate: input.endDate,
        createdAt: now,
        updatedAt: now
      });
      if (!normalized) return null;

      await persistGoal(normalized);
      showToast('Meta criada.');
      return normalized;
    },
    [persistGoal, showToast]
  );

  const saveGoal = useCallback(
    async (goal: Goal): Promise<boolean> => {
      const normalized = normalizeGoal({ ...goal, updatedAt: Date.now() });
      if (!normalized) return false;
      return persistGoal(normalized);
    },
    [persistGoal]
  );

  const updateGoal = useCallback(
    async (goalId: string, updates: Partial<CreateGoalInput>): Promise<boolean> => {
      const existing = goalsRef.current.find((g) => g.id === goalId);
      if (!existing) return false;

      const nextKind = updates.kind ?? existing.kind;
      const candidate: Record<string, unknown> = {
        ...existing,
        ...updates,
        kind: nextKind,
        id: existing.id,
        createdAt: existing.createdAt,
        updatedAt: Date.now()
      };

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

      // Ao trocar o tipo ou alvo, remove doneAt se não for mais alcançada
      if (nextKind !== existing.kind) {
        delete candidate.doneAt;
      }

      const normalized = normalizeGoal(candidate);
      if (!normalized) return false;

      await persistGoal(normalized);
      showToast('Meta atualizada.');
      return true;
    },
    [persistGoal, showToast]
  );

  const deleteGoal = useCallback(
    async (goalId: string): Promise<boolean> => {
      const existing = goalsRef.current.find((g) => g.id === goalId);
      if (!existing) return false;

      const next = goalsRef.current.filter((g) => g.id !== goalId);
      commitLocal(next);

      const activeUser = userRef.current;
      if (activeUser && db && isFirebaseConfigured) {
        try {
          const ref = doc(db, 'artifacts', appId, 'users', activeUser.uid, 'goals', goalId);
          await deleteDoc(ref);
          setSyncError(null);
        } catch (err) {
          console.error('[Firestore] Servidor recusou a exclusão da meta:', err);
          // Restaura a meta para não sumir calada
          commitLocal([...goalsRef.current, existing].sort((a, b) => b.createdAt - a.createdAt));
          const msg = 'Não foi possível excluir a meta na nuvem.';
          setSyncError(msg);
          showToast(msg);
          return false;
        }
      }

      showToast('Meta excluída.');
      return true;
    },
    [commitLocal, showToast]
  );

  const adjustManualGoal = useCallback(
    async (goalId: string, delta: number, opts?: { discreet?: boolean }) => {
      const existing = goalsRef.current.find((g) => g.id === goalId);
      if (!existing || existing.kind !== 'manual') return;

      const prevCurrent = existing.current ?? 0;
      const prevDoneAt = existing.doneAt;
      const nextCurrent = Math.min(MAX_GOAL_CURRENT, Math.max(MIN_GOAL_CURRENT, prevCurrent + delta));
      if (nextCurrent === prevCurrent) return;

      const target = existing.target ?? 1;
      const reachedNow = prevCurrent < target && nextCurrent >= target;
      const updated: Goal = {
        ...existing,
        current: nextCurrent,
        updatedAt: Date.now(),
        ...(nextCurrent >= target
          ? { doneAt: existing.doneAt ?? Date.now() }
          : { doneAt: undefined })
      };

      await persistGoal(updated);

      if (reachedNow) {
        const label = opts?.discreet ? 'Meta alcançada!' : `Meta alcançada: ${existing.title}!`;
        showToast(label, {
          label: 'Desfazer',
          onClick: () => {
            void persistGoal({
              ...updated,
              current: prevCurrent,
              doneAt: prevDoneAt,
              updatedAt: Date.now()
            });
          }
        });
      }
    },
    [persistGoal, showToast]
  );

  const toggleGoalDone = useCallback(
    async (goalId: string, opts?: { discreet?: boolean }) => {
      const existing = goalsRef.current.find((g) => g.id === goalId);
      if (!existing) return;

      const prevDoneAt = existing.doneAt;
      const markingDone = !prevDoneAt;
      const updated: Goal = {
        ...existing,
        doneAt: markingDone ? Date.now() : undefined,
        updatedAt: Date.now()
      };

      await persistGoal(updated);

      if (markingDone) {
        const label = opts?.discreet ? 'Meta alcançada!' : `Meta alcançada: ${existing.title}!`;
        showToast(label, {
          label: 'Desfazer',
          onClick: () => {
            void persistGoal({
              ...updated,
              doneAt: prevDoneAt,
              updatedAt: Date.now()
            });
          }
        });
      } else {
        showToast('Meta reaberta.');
      }
    },
    [persistGoal, showToast]
  );

  const toggleArchiveGoal = useCallback(
    async (goalId: string) => {
      const existing = goalsRef.current.find((g) => g.id === goalId);
      if (!existing) return;

      const nextArchived = !existing.archived;
      const updated: Goal = {
        ...existing,
        archived: nextArchived ? true : undefined,
        updatedAt: Date.now()
      };

      await persistGoal(updated);
      showToast(nextArchived ? 'Meta arquivada.' : 'Meta restaurada.');
    },
    [persistGoal, showToast]
  );

  const detachHabit = useCallback(
    async (habitId: string) => {
      const { next, changed } = detachHabitFromGoals(goalsRef.current, habitId, Date.now());
      if (changed.length === 0) return;
      commitLocal(next);

      const activeUser = userRef.current;
      if (activeUser && db && isFirebaseConfigured) {
        const activeDb = db;
        try {
          await Promise.all(
            changed.map((g) =>
              setDoc(
                doc(activeDb, 'artifacts', appId, 'users', activeUser.uid, 'goals', g.id),
                toFirestoreGoal(g)
              )
            )
          );
          setSyncError(null);
        } catch (err) {
          console.error('[Firestore] Falha ao desvincular hábito das metas:', err);
          const msg = 'O hábito foi excluído, mas não foi possível atualizar as metas na nuvem.';
          setSyncError(msg);
          showToast(msg);
        }
      }
    },
    [commitLocal, showToast]
  );

  const getGoalsForHabit = useCallback(
    (habitId: string) => goals.filter((g) => g.habitId === habitId && !g.archived),
    [goals]
  );

  const activeGoals = useMemo(() => goals.filter((g) => !g.archived), [goals]);
  const archivedGoals = useMemo(() => goals.filter((g) => g.archived), [goals]);

  const clearSyncError = useCallback(() => setSyncError(null), []);

  const value = useMemo(
    () => ({
      goals,
      activeGoals,
      archivedGoals,
      syncError,
      clearSyncError,
      createGoal,
      saveGoal,
      updateGoal,
      deleteGoal,
      adjustManualGoal,
      toggleGoalDone,
      toggleArchiveGoal,
      detachHabit,
      getGoalsForHabit
    }),
    [
      goals,
      activeGoals,
      archivedGoals,
      syncError,
      clearSyncError,
      createGoal,
      saveGoal,
      updateGoal,
      deleteGoal,
      adjustManualGoal,
      toggleGoalDone,
      toggleArchiveGoal,
      detachHabit,
      getGoalsForHabit
    ]
  );

  return <GoalsContext.Provider value={value}>{children}</GoalsContext.Provider>;
};

export const useGoals = () => {
  const ctx = useContext(GoalsContext);
  if (!ctx) {
    throw new Error('useGoals deve ser utilizado dentro de um GoalsProvider');
  }
  return ctx;
};
