import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type Goal, type GoalCadence, type GoalKind } from '@/types/goal';
import { useHabits } from '@/context/HabitsContext';
import {
  getLastSyncedUid,
  hasGoalsMigrated,
  loadGoalsPendingOps,
  loadLocalGoals,
  saveGoalsPendingOps,
  saveLocalGoals,
  setGoalsMigrated
} from '@/lib/storage';
import {
  MAX_GOAL_CURRENT,
  MIN_GOAL_CURRENT,
  detachHabitFromGoals,
  newGoalId,
  normalizeGoal,
  reconcileGoalsSnapshot,
  toFirestoreGoal,
  type PendingGoalOps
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

  const pendingRef = useRef<PendingGoalOps>(loadGoalsPendingOps());
  /** Tentativas já disparadas nesta sessão (evita reenvio em voo ou laço após recusa) */
  const attemptedUpsertsRef = useRef<Record<string, number>>({});
  const attemptedDeletesRef = useRef<Record<string, number>>({});
  const [syncError, setSyncError] = useState<string | null>(null);
  const initialSnapshotDoneRef = useRef<string | null>(null);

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

  const commitPending = useCallback((next: PendingGoalOps) => {
    pendingRef.current = next;
    saveGoalsPendingOps(next);
  }, []);

  const markPendingUpsert = useCallback(
    (goalId: string, updatedAt: number) => {
      const next: PendingGoalOps = {
        upserts: { ...pendingRef.current.upserts, [goalId]: updatedAt },
        deletes: { ...pendingRef.current.deletes }
      };
      delete next.deletes[goalId];
      commitPending(next);
    },
    [commitPending]
  );

  const clearPendingUpsertIfMatch = useCallback(
    (goalId: string, updatedAt: number) => {
      if (pendingRef.current.upserts[goalId] !== updatedAt) return;
      const upserts = { ...pendingRef.current.upserts };
      delete upserts[goalId];
      commitPending({ upserts, deletes: { ...pendingRef.current.deletes } });
    },
    [commitPending]
  );

  const markPendingDelete = useCallback(
    (goalId: string, deletedAt: number) => {
      const upserts = { ...pendingRef.current.upserts };
      delete upserts[goalId];
      const next: PendingGoalOps = {
        upserts,
        deletes: { ...pendingRef.current.deletes, [goalId]: deletedAt }
      };
      commitPending(next);
    },
    [commitPending]
  );

  const clearPendingDeleteIfMatch = useCallback(
    (goalId: string, deletedAt: number) => {
      if (pendingRef.current.deletes[goalId] !== deletedAt) return;
      const deletes = { ...pendingRef.current.deletes };
      delete deletes[goalId];
      commitPending({ upserts: { ...pendingRef.current.upserts }, deletes });
    },
    [commitPending]
  );

  // Dispara gravação no Firestore em segundo plano sem travar a interface
  const pushGoalInBackground = useCallback(
    (goal: Goal) => {
      const activeUser = userRef.current;
      if (!activeUser || !db || !isFirebaseConfigured) return;
      if (attemptedUpsertsRef.current[goal.id] === goal.updatedAt) return;
      attemptedUpsertsRef.current[goal.id] = goal.updatedAt;

      const ref = doc(db, 'artifacts', appId, 'users', activeUser.uid, 'goals', goal.id);
      void setDoc(ref, toFirestoreGoal(goal))
        .then(() => {
          if (userRef.current?.uid !== activeUser.uid) return;
          clearPendingUpsertIfMatch(goal.id, goal.updatedAt);
          setSyncError(null);
        })
        .catch((err) => {
          if (userRef.current?.uid !== activeUser.uid) return;
          console.error('[Firestore] Servidor recusou a gravação da meta:', err);
          // Mantém a meta local e pendente, mas NÃO limpa attemptedUpsertsRef (evita laço de reenvio nesta sessão)
          const msg = 'Não foi possível salvar a meta na nuvem. Ela continua salva neste aparelho.';
          setSyncError(msg);
          showToast(msg);
        });
    },
    [clearPendingUpsertIfMatch, showToast]
  );

  // Dispara exclusão no Firestore em segundo plano sem travar a interface
  const deleteGoalInBackground = useCallback(
    (goal: Goal, deletedAt: number) => {
      const activeUser = userRef.current;
      if (!activeUser || !db || !isFirebaseConfigured) return;
      if (attemptedDeletesRef.current[goal.id] === deletedAt) return;
      attemptedDeletesRef.current[goal.id] = deletedAt;

      const ref = doc(db, 'artifacts', appId, 'users', activeUser.uid, 'goals', goal.id);
      void deleteDoc(ref)
        .then(() => {
          if (userRef.current?.uid !== activeUser.uid) return;
          clearPendingDeleteIfMatch(goal.id, deletedAt);
          setSyncError(null);
        })
        .catch((err) => {
          if (userRef.current?.uid !== activeUser.uid) return;
          console.error('[Firestore] Servidor recusou a exclusão da meta:', err);
          clearPendingDeleteIfMatch(goal.id, deletedAt);
          // Restaura a meta para não sumir calada; attemptedDeletesRef impede reenvio em laço
          const restored = [...goalsRef.current.filter((g) => g.id !== goal.id), goal].sort(
            (a, b) => b.createdAt - a.createdAt
          );
          commitLocal(restored);
          const msg = 'Não foi possível excluir a meta na nuvem.';
          setSyncError(msg);
          showToast(msg);
        });
    },
    [clearPendingDeleteIfMatch, commitLocal, showToast]
  );

  // Sincronização em tempo real com Firestore (`goals/{goalId}`)
  useEffect(() => {
    if (!user || !db || !isFirebaseConfigured) {
      initialSnapshotDoneRef.current = null;
      attemptedUpsertsRef.current = {};
      attemptedDeletesRef.current = {};
      setSyncError(null);
      pendingRef.current = loadGoalsPendingOps();
      const local = loadLocalGoals();
      goalsRef.current = local;
      setGoals(local);
      return;
    }

    const activeDb = db;
    const uid = user.uid;
    const lastUid = getLastSyncedUid();
    const isDifferentOwner = lastUid !== null && lastUid !== uid;

    // Troca de conta: limpa imediatamente as metas da conta anterior antes do primeiro snapshot
    if (isDifferentOwner) {
      attemptedUpsertsRef.current = {};
      attemptedDeletesRef.current = {};
      commitPending({ upserts: {}, deletes: {} });
      commitLocal([]);
      setSyncError(null);
    }

    const goalsCol = collection(activeDb, 'artifacts', appId, 'users', uid, 'goals');

    const unsub = onSnapshot(
      goalsCol,
      (snapshot) => {
        const remoteGoals: Goal[] = [];
        const remotePendingWriteIds = new Set<string>();
        snapshot.forEach((snap) => {
          if (snap.metadata?.hasPendingWrites) {
            remotePendingWriteIds.add(snap.id);
          }
          const normalized = normalizeGoal({ id: snap.id, ...snap.data() });
          if (normalized) remoteGoals.push(normalized);
        });

        const removedRemoteIds = new Set<string>();
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'removed') {
            removedRemoteIds.add(change.doc.id);
          }
        });

        const isInitialSnapshot = initialSnapshotDoneRef.current !== uid;
        const fromCache = Boolean(snapshot.metadata?.fromCache);
        const hasPendingWrites = Boolean(snapshot.metadata?.hasPendingWrites);

        const decision = reconcileGoalsSnapshot({
          uid,
          lastSyncedUid: getLastSyncedUid(),
          hasMigrated: hasGoalsMigrated(uid),
          fromCache,
          hasPendingWrites,
          remotePendingWriteIds,
          attemptedUpserts: attemptedUpsertsRef.current,
          attemptedDeletes: attemptedDeletesRef.current,
          localGoals: goalsRef.current,
          remoteGoals,
          removedRemoteIds,
          pending: pendingRef.current,
          isInitialSnapshot
        });

        if (decision.ignoredEmptyCache) {
          return;
        }

        if (!fromCache && !hasPendingWrites) {
          initialSnapshotDoneRef.current = uid;
        }
        if (decision.markMigrated) {
          setGoalsMigrated(uid, true);
        }

        commitPending(decision.nextPending);
        commitLocal(decision.nextLocal);

        for (const g of decision.toUpload) {
          pushGoalInBackground(g);
        }
        for (const id of decision.toDelete) {
          const deletedAt = decision.nextPending.deletes[id] ?? Date.now();
          if (attemptedDeletesRef.current[id] === deletedAt) continue;
          attemptedDeletesRef.current[id] = deletedAt;
          const ref = doc(activeDb, 'artifacts', appId, 'users', uid, 'goals', id);
          void deleteDoc(ref)
            .then(() => {
              if (userRef.current?.uid !== uid) return;
              clearPendingDeleteIfMatch(id, deletedAt);
            })
            .catch((err) => {
              if (userRef.current?.uid !== uid) return;
              console.warn('[Firestore] Falha ao confirmar exclusão pendente da meta:', err);
              clearPendingDeleteIfMatch(id, deletedAt);
              const msg = 'Não foi possível sincronizar a exclusão de uma meta na nuvem.';
              setSyncError(msg);
              showToast(msg);
            });
        }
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
  }, [user, commitLocal, commitPending, pushGoalInBackground, clearPendingDeleteIfMatch, showToast]);

  const persistGoal = useCallback(
    (goal: Goal): boolean => {
      const next = [...goalsRef.current.filter((g) => g.id !== goal.id), goal].sort(
        (a, b) => b.createdAt - a.createdAt
      );
      const savedLocally = commitLocal(next);
      // Sempre marca como pendente (inclusive desconectado) para não perder ao entrar de novo
      markPendingUpsert(goal.id, goal.updatedAt);
      if (userRef.current && db && isFirebaseConfigured) {
        pushGoalInBackground(goal);
      }
      return savedLocally;
    },
    [commitLocal, markPendingUpsert, pushGoalInBackground]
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

      const saved = persistGoal(normalized);
      if (saved) showToast('Meta criada.');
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

      // Ao trocar o tipo, limpa doneAt
      if (nextKind !== existing.kind) {
        delete candidate.doneAt;
      }

      const normalized = normalizeGoal(candidate);
      if (!normalized) return false;

      // Recalcula doneAt para metas manuais (ex.: aumentar alvo de 12 para 24 com 12 feitos reabre a meta)
      if (normalized.kind === 'manual') {
        const cur = normalized.current ?? 0;
        const tgt = normalized.target ?? 1;
        if (cur >= tgt) {
          normalized.doneAt = normalized.doneAt ?? Date.now();
        } else {
          delete normalized.doneAt;
        }
      }

      const saved = persistGoal(normalized);
      if (saved) showToast('Meta atualizada.');
      return saved;
    },
    [persistGoal, showToast]
  );

  const deleteGoal = useCallback(
    async (goalId: string): Promise<boolean> => {
      const existing = goalsRef.current.find((g) => g.id === goalId);
      if (!existing) return false;

      const deletedAt = Date.now();
      const next = goalsRef.current.filter((g) => g.id !== goalId);
      commitLocal(next);

      // Sempre marca exclusão como pendente (inclusive desconectado)
      markPendingDelete(goalId, deletedAt);
      if (userRef.current && db && isFirebaseConfigured) {
        deleteGoalInBackground(existing, deletedAt);
      }

      showToast('Meta excluída.');
      return true;
    },
    [commitLocal, markPendingDelete, deleteGoalInBackground, showToast]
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

      persistGoal(updated);

      if (reachedNow) {
        const label = opts?.discreet ? 'Meta alcançada!' : `Meta alcançada: ${existing.title}!`;
        showToast(label, {
          label: 'Desfazer',
          onClick: () => {
            persistGoal({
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

      persistGoal(updated);

      if (markingDone) {
        const label = opts?.discreet ? 'Meta alcançada!' : `Meta alcançada: ${existing.title}!`;
        showToast(label, {
          label: 'Desfazer',
          onClick: () => {
            persistGoal({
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

      const saved = persistGoal(updated);
      if (saved) showToast(nextArchived ? 'Meta arquivada.' : 'Meta restaurada.');
    },
    [persistGoal, showToast]
  );

  const detachHabit = useCallback(
    async (habitId: string) => {
      const { next, changed } = detachHabitFromGoals(goalsRef.current, habitId, Date.now());
      if (changed.length === 0) return;
      commitLocal(next);

      for (const g of changed) {
        markPendingUpsert(g.id, g.updatedAt);
        if (userRef.current && db && isFirebaseConfigured) {
          pushGoalInBackground(g);
        }
      }
    },
    [commitLocal, markPendingUpsert, pushGoalInBackground]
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
