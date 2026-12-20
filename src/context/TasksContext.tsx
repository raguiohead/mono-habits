import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { type PomoTask } from '@/types/habit';
import { loadLocalTasks, saveLocalTasks } from '@/lib/storage';
import {
  createPomoTask,
  normalizeTask,
  toFirestoreTask,
  MIN_TASK_POMOS,
  MAX_TASK_POMOS,
  DEFAULT_TASK_POMOS,
  getLinkableTasks,
  sortActiveTasks,
  isValidTaskDate,
  isValidTaskTime
} from '@/lib/tasks';
import { useHabits } from '@/context/HabitsContext';
import { useSettings } from '@/context/SettingsContext';
import {
  canSyncInBackground,
  getTasksToken,
  clearTasksToken,
  formatGoogleTasksError,
  classifyGoogleTasksError,
  subscribeGoogleTokenChanges,
  getTasksTokenExpiresAt
} from '@/lib/googleTasksAuth';
import {
  createSyncScheduler,
  isRetryableSyncError,
  type SyncScheduler,
  type SyncRunOutcome
} from '@/lib/tasksSyncScheduler';
import {
  executeTasksSync,
  applySyncResult,
  tasksToRemoveOnListSwitch,
  detectListConflict,
  type ListConflict
} from '@/lib/tasksSync';
import {
  db,
  appId,
  isFirebaseConfigured,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot
} from '@/lib/firebase';

interface TasksContextType {
  /** Todas as tarefas não deletadas */
  tasks: PomoTask[];
  /** Tarefas ativas (não concluídas e não deletadas), ordenadas */
  activeTasks: PomoTask[];
  /** Tarefas concluídas (não deletadas), ordenadas pela conclusão mais recente */
  completedTasks: PomoTask[];
  /** Tarefas disponíveis para vincular ao timer Pomo */
  linkableTasks: PomoTask[];
  /** Cria uma nova tarefa com estimativa de pomos e prazo opcional */
  createTask: (
    title: string,
    estimatedPomos?: number,
    notes?: string,
    opts?: { dueDate?: string; dueTime?: string }
  ) => Promise<PomoTask>;
  /** Salva alterações completas em uma tarefa */
  saveTask: (task: PomoTask) => Promise<void>;
  /** Atualiza múltiplas tarefas em lote (sem disparar toasts individuais) */
  updateTasksBatch: (updatedTasks: PomoTask[]) => Promise<void>;
  /** Atualiza campos parciais da tarefa (título, notas, estimativa, prazo) */
  updateTask: (
    taskId: string,
    updates: Partial<Pick<PomoTask, 'title' | 'notes' | 'estimatedPomos' | 'dueDate' | 'dueTime'>>
  ) => Promise<void>;
  /** Exclui tarefa (tombstone com deleted: true para sincronização) */
  deleteTask: (taskId: string) => Promise<void>;
  /** Alterna o status concluído/pendente da tarefa */
  toggleTaskDone: (taskId: string) => Promise<void>;
  /** Reordena a lista de tarefas ativas */
  reorderTasks: (orderedTaskIds: string[]) => Promise<void>;
  /** Incrementa a estimativa de pomos de uma tarefa (+1 pomo) */
  incrementTaskEstimate: (taskId: string, delta?: number) => Promise<void>;
  /** Obtém todas as tarefas, incluindo tombstones (para o motor de sync) */
  getAllTasksWithDeleted: () => PomoTask[];
  /** Sincronização em andamento com o Google Tasks */
  isSyncingGoogle: boolean;
  /** Mensagem de erro ao sincronizar com Google Tasks (ou null) */
  googleSyncError: string | null;
  /** Lista conectada, mas na web o token está ausente/expirado e exige clique para reconectar */
  needsGoogleReconnect: boolean;
  /** Executa sincronização bidirecional com o Google Tasks */
  syncWithGoogle: (opts?: { interactive?: boolean }) => Promise<boolean>;
  /** Reconecta interativamente (via gesto do usuário) e sincroniza imediatamente */
  reconnectGoogleTasks: () => Promise<boolean>;
  /** Conecta uma lista do Google Tasks */
  connectGoogleTasks: (listId: string, listTitle: string) => Promise<void>;
  /** Desconecta do Google Tasks e remove a lista */
  disconnectGoogleTasks: () => Promise<void>;
  /** Outro aparelho definiu uma lista diferente da usada aqui; aguarda a escolha do usuário */
  pendingListConflict: ListConflict | null;
  /** 'adopt' = usar a lista da conta (descarta aqui as tarefas da outra lista); 'keep' = manter a daqui e trocar a conta */
  resolveListConflict: (choice: 'adopt' | 'keep') => Promise<void>;
}

const TasksContext = createContext<TasksContextType | undefined>(undefined);

export const TasksProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, showToast } = useHabits();
  const userRef = useRef(user);
  userRef.current = user;
  const { settings, updateSettings } = useSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [rawTasks, setRawTasks] = useState<PomoTask[]>(() => loadLocalTasks());
  const rawTasksRef = useRef<PomoTask[]>(rawTasks);
  rawTasksRef.current = rawTasks;

  const [isSyncingGoogle, setIsSyncingGoogle] = useState(false);
  const isSyncingGoogleRef = useRef(false);
  const [pendingListConflict, setPendingListConflict] = useState<ListConflict | null>(null);
  const pendingListConflictRef = useRef<ListConflict | null>(null);
  pendingListConflictRef.current = pendingListConflict;
  const [googleSyncError, setGoogleSyncError] = useState<string | null>(null);
  const [tokenVersion, setTokenVersion] = useState(0);
  const schedulerRef = useRef<SyncScheduler | null>(null);
  const nextInteractiveRef = useRef(false);

  const initialSyncedRef = useRef(false);

  // Reavalia disponibilidade do token quando ele muda em memória (adquirido, limpo ou 401)
  useEffect(() => subscribeGoogleTokenChanges(() => setTokenVersion((v) => v + 1)), []);

  const connectedListId = settings.googleTasks?.listId;
  const needsGoogleReconnect = useMemo(
    () => Boolean(connectedListId) && !canSyncInBackground(),
    // tokenVersion força reavaliação quando o token muda em memória ou expira
    [connectedListId, tokenVersion]
  );

  // Na web, agenda atualização do estado assim que o token em memória entrar na margem de expiração
  useEffect(() => {
    if (!connectedListId) return;
    const expiresAt = getTasksTokenExpiresAt();
    if (!expiresAt) return;
    const remainingMs = expiresAt - 60_000 - Date.now();
    if (remainingMs <= 0) {
      setTokenVersion((v) => v + 1);
      return;
    }
    const timer = window.setTimeout(() => setTokenVersion((v) => v + 1), remainingMs + 50);
    return () => window.clearTimeout(timer);
  }, [connectedListId, tokenVersion]);

  // Execução interna da sincronização com o Google Tasks
  const runSyncInternal = useCallback(
    async (interactive: boolean): Promise<SyncRunOutcome> => {
      const config = settingsRef.current.googleTasks;
      if (!config?.listId) return { ok: false };

      // Enquanto o usuário não decide qual lista vale, não sincroniza (evita misturar listas)
      if (pendingListConflictRef.current) return { ok: false };
      // Evita dois syncs simultâneos concorrentes
      if (isSyncingGoogleRef.current) return { ok: false };
      isSyncingGoogleRef.current = true;
      setIsSyncingGoogle(true);
      setGoogleSyncError(null);

      try {
        const activeUser = userRef.current;
        const token = await getTasksToken({
          interactive,
          loginHint: activeUser?.email || undefined
        });
        const syncStartedAt = Date.now();
        const { nextTasks, syncedAt } = await executeTasksSync({
          listId: config.listId,
          accessToken: token,
          localTasks: rawTasksRef.current
        });

        const { mergedTasks, changedTasks } = applySyncResult(
          rawTasksRef.current,
          nextTasks,
          syncStartedAt
        );

        rawTasksRef.current = mergedTasks;
        setRawTasks(mergedTasks);
        saveLocalTasks(mergedTasks);

        // Grava no Firestore apenas as tarefas que sofreram mutação no sync
        if (activeUser && db && isFirebaseConfigured && changedTasks.length > 0) {
          await Promise.all(
            changedTasks.map((t) => {
              const taskRef = doc(db!, 'artifacts', appId, 'users', activeUser.uid, 'tasks', t.id);
              return setDoc(taskRef, toFirestoreTask(t));
            })
          );
        }

        const latestConfig = settingsRef.current.googleTasks;
        if (latestConfig?.listId === config.listId) {
          const nextGoogleTasks = {
            ...latestConfig,
            lastSyncAt: syncedAt
          };
          settingsRef.current = { ...settingsRef.current, googleTasks: nextGoogleTasks };
          updateSettings({ googleTasks: nextGoogleTasks });
        }

        return { ok: true };
      } catch (err: any) {
        console.warn('[TasksContext] Erro ao sincronizar com Google Tasks:', err);
        if (classifyGoogleTasksError(err) === 'canceled') {
          return { ok: false, retryable: false };
        }
        const msg = formatGoogleTasksError(err) || 'Falha na sincronização com o Google Tasks.';
        setGoogleSyncError(msg);
        return { ok: false, retryable: isRetryableSyncError(err) };
      } finally {
        isSyncingGoogleRef.current = false;
        setIsSyncingGoogle(false);
      }
    },
    [updateSettings]
  );

  // Inicializa o agendador de gatilhos automáticos
  if (!schedulerRef.current) {
    schedulerRef.current = createSyncScheduler({
      runSync: () => {
        const interactive = nextInteractiveRef.current;
        nextInteractiveRef.current = false;
        return runSyncInternal(interactive);
      },
      canRun: () =>
        Boolean(settingsRef.current.googleTasks?.listId) &&
        !pendingListConflictRef.current &&
        canSyncInBackground(),
      isVisible: () => typeof document === 'undefined' || document.visibilityState === 'visible'
    });
  }

  // Sincronização manual ou disparada após reconexão (bypassa debounce, intervalo mínimo e backoff)
  const syncWithGoogle = useCallback(
    async (opts?: { interactive?: boolean }): Promise<boolean> => {
      const scheduler = schedulerRef.current!;
      nextInteractiveRef.current = opts?.interactive ?? false;
      const outcome = await scheduler.triggerNow();
      return outcome.ok;
    },
    []
  );

  const reconnectGoogleTasks = useCallback(async (): Promise<boolean> => {
    const ok = await syncWithGoogle({ interactive: true });
    if (ok) {
      showToast('Reconectado e sincronizado com o Google Tasks!');
    }
    return ok;
  }, [syncWithGoogle, showToast]);

  const triggerDebouncedGoogleSync = useCallback(() => {
    if (!settingsRef.current.googleTasks?.listId || !canSyncInBackground()) return;
    schedulerRef.current?.triggerLocalChange();
  }, []);

  // Gatilhos automáticos: abrir o app, voltar à aba/janela, voltar online e a cada ~60 s enquanto visível
  useEffect(() => {
    const scheduler = schedulerRef.current;
    if (!scheduler) return;

    if (!connectedListId || pendingListConflict || needsGoogleReconnect) {
      scheduler.stop();
      return;
    }

    scheduler.start();

    const onVisibilityChange = () => scheduler.handleVisibilityChange();
    const onFocus = () => scheduler.triggerForeground();
    const onOnline = () => scheduler.triggerForeground({ resetBackoff: true });

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);

    return () => {
      scheduler.stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [connectedListId, pendingListConflict, needsGoogleReconnect]);

  const connectGoogleTasks = useCallback(
    async (listId: string, listTitle: string) => {
      // 1. Remove tarefas vinculadas a outra lista imediatamente (hard delete)
      const toRemove = tasksToRemoveOnListSwitch(rawTasksRef.current, listId);
      if (toRemove.length > 0) {
        const toRemoveIds = new Set(toRemove.map((t) => t.id));
        setRawTasks((prev) => {
          const next = prev.filter((t) => !toRemoveIds.has(t.id));
          saveLocalTasks(next);
          return next;
        });
      }

      // 2. Com login: Firestore é a fonte da verdade do prefs/googleTasks e executa deleteDoc das tarefas antigas
      if (user && db && isFirebaseConfigured) {
        const activeDb = db;
        // Hard delete no Firestore (nunca tombstone)
        await Promise.all(
          toRemove.map((t) => {
            const taskRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'tasks', t.id);
            return deleteDoc(taskRef).catch((err) =>
              console.warn(`[Firestore] Falha ao excluir tarefa antiga ${t.id}:`, err)
            );
          })
        );

        const prefRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'prefs', 'googleTasks');
        await setDoc(prefRef, {
          listId,
          listTitle,
          updatedAt: Date.now()
        }).catch((err) =>
          console.error('[Firestore] Falha ao salvar doc prefs/googleTasks:', err)
        );

        localStorage.setItem(`mono_gt_migrated_${user.uid}`, '1');
      }

      // 3. Atualiza cache local
      updateSettings({
        googleTasks: {
          listId,
          listTitle
        }
      });

      // 4. Dispara sincronização com a nova lista
      setTimeout(() => {
        void syncWithGoogle({ interactive: false });
      }, 100);
    },
    [user, updateSettings, syncWithGoogle]
  );

  const disconnectGoogleTasks = useCallback(async () => {
    clearTasksToken();
    setGoogleSyncError(null);

    // Se autenticado, remove a preferência no Firestore
    if (user && db && isFirebaseConfigured) {
      const activeDb = db;
      const prefRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'prefs', 'googleTasks');
      await deleteDoc(prefRef).catch((err) =>
        console.warn('[Firestore] Falha ao excluir doc prefs/googleTasks:', err)
      );
      localStorage.setItem(`mono_gt_migrated_${user.uid}`, '1');
    }

    // Não remove tarefas nem vínculos locais: apenas para de sincronizar
    updateSettings({ googleTasks: undefined });
    showToast('Google Tasks desconectado.');
  }, [user, updateSettings, showToast]);

  /** Adota a lista salva na conta: atualiza o cache local e expurga as tarefas vinculadas a outra lista */
  const applyRemoteList = useCallback(
    (remote: { listId: string; listTitle: string }) => {
      const currentConfig = settingsRef.current.googleTasks;
      const isSameList = currentConfig?.listId === remote.listId;

      updateSettings({
        googleTasks: {
          listId: remote.listId,
          listTitle: remote.listTitle,
          lastSyncAt: isSameList ? currentConfig?.lastSyncAt : undefined
        }
      });

      // As deleções no Firestore já chegam pelo snapshot de tasks; aqui garante que o estado local não reenvie nada
      const toRemove = tasksToRemoveOnListSwitch(rawTasksRef.current, remote.listId);
      if (toRemove.length > 0) {
        const toRemoveIds = new Set(toRemove.map((t) => t.id));
        setRawTasks((prev) => {
          const next = prev.filter((t) => !toRemoveIds.has(t.id));
          saveLocalTasks(next);
          return next;
        });

        if (user && db && isFirebaseConfigured) {
          const activeDb = db;
          toRemove.forEach((t) => {
            const taskRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'tasks', t.id);
            deleteDoc(taskRef).catch(() => {});
          });
        }
      }
    },
    [user, updateSettings]
  );

  const resolveListConflict = useCallback(
    async (choice: 'adopt' | 'keep') => {
      const conflict = pendingListConflictRef.current;
      if (!conflict) return;
      setPendingListConflict(null);
      pendingListConflictRef.current = null;
      if (choice === 'adopt') {
        applyRemoteList(conflict.remote);
      } else {
        // Mantém a lista deste aparelho e troca a lista da conta (remove as tarefas da outra lista)
        await connectGoogleTasks(conflict.local.listId, conflict.local.listTitle);
      }
    },
    [applyRemoteList, connectGoogleTasks]
  );

  // Sincronização em tempo real das preferências da conta (prefs/googleTasks) via Firestore
  useEffect(() => {
    if (!user || !db || !isFirebaseConfigured) return;

    const activeDb = db;
    const prefRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'prefs', 'googleTasks');

    const unsub = onSnapshot(
      prefRef,
      (snapshot) => {
        const migrationKey = `mono_gt_migrated_${user.uid}`;
        const hasMigrated = localStorage.getItem(migrationKey) === '1';

        if (snapshot.exists()) {
          localStorage.setItem(migrationKey, '1');
          const data = snapshot.data();
          const remoteListId =
            typeof data?.listId === 'string' ? data.listId.trim().slice(0, 100) : '';
          const remoteListTitle =
            typeof data?.listTitle === 'string' ? data.listTitle.trim().slice(0, 100) : '';

          if (remoteListId && remoteListTitle) {
            const remote = { listId: remoteListId, listTitle: remoteListTitle };
            const conflict = detectListConflict(settingsRef.current.googleTasks, remote, rawTasksRef.current);
            if (conflict) {
              // Adotar a lista da conta descartaria tarefas deste aparelho: o usuário decide
              setPendingListConflict(conflict);
            } else {
              setPendingListConflict(null);
              applyRemoteList(remote);
            }
          }
        } else {
          // Documento não existe no Firestore
          if (!hasMigrated) {
            // Migração: se o doc não existe e há settings.googleTasks local, grava no Firestore uma vez
            localStorage.setItem(migrationKey, '1');
            const localConfig = settingsRef.current.googleTasks;
            if (localConfig?.listId && localConfig?.listTitle) {
              setDoc(prefRef, {
                listId: localConfig.listId.slice(0, 100),
                listTitle: localConfig.listTitle.slice(0, 100),
                updatedAt: Date.now()
              }).catch((err) =>
                console.warn('[Firestore] Falha ao migrar pref googleTasks local:', err)
              );
              return;
            }
          }

          // Se já migrou ou não há lista local, a conta está sem lista conectada
          setPendingListConflict(null);
          if (settingsRef.current.googleTasks) {
            updateSettings({ googleTasks: undefined });
          }
        }
      },
      (error) => {
        console.warn('[Firestore] Erro ao sincronizar prefs/googleTasks:', error);
      }
    );

    return () => {
      unsub();
    };
  }, [user, updateSettings, applyRemoteList]);

  // Sincronização em tempo real das tarefas via Firestore
  useEffect(() => {
    if (!user || !db || !isFirebaseConfigured) {
      initialSyncedRef.current = false;
      const local = loadLocalTasks();
      setRawTasks(local);
      return;
    }

    const activeDb = db;
    const tasksCol = collection(activeDb, 'artifacts', appId, 'users', user.uid, 'tasks');

    const unsub = onSnapshot(
      tasksCol,
      (snapshot) => {
        const remoteTasks: PomoTask[] = [];
        snapshot.forEach((snap) => {
          const normalized = normalizeTask({ id: snap.id, ...snap.data() });
          if (normalized) {
            remoteTasks.push(normalized);
          }
        });

        // Identifica IDs removidos no Firestore (via deleteDoc)
        const removedRemoteIds = new Set<string>();
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'removed') {
            removedRemoteIds.add(change.doc.id);
          }
        });

        // Migração inicial: se a nuvem não tiver nenhuma tarefa e existirem tarefas locais offline
        if (!initialSyncedRef.current) {
          initialSyncedRef.current = true;
          const localTasks = rawTasksRef.current;
          if (remoteTasks.length === 0 && localTasks.length > 0) {
            localTasks.forEach((t) => {
              const taskRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'tasks', t.id);
              setDoc(taskRef, toFirestoreTask(t)).catch((err) =>
                console.warn('[Firestore] Falha ao migrar tarefa local para nuvem:', err)
              );
            });
            return;
          }
        }

        // Reconciliação com merge LWW para evitar regressão se houver writes pendentes
        setRawTasks((current) => {
          const map = new Map<string, PomoTask>();
          const activeListId = settingsRef.current.googleTasks?.listId;

          for (const item of current) {
            // Ignora tarefas que foram excluídas com deleteDoc no Firestore
            if (removedRemoteIds.has(item.id)) {
              continue;
            }
            // Ignora tarefas vinculadas a outra lista
            if (item.google?.listId && activeListId && item.google.listId !== activeListId) {
              continue;
            }
            map.set(item.id, item);
          }
          for (const remote of remoteTasks) {
            // Ignora tarefas remotas vinculadas a outra lista
            if (remote.google?.listId && activeListId && remote.google.listId !== activeListId) {
              continue;
            }
            const local = map.get(remote.id);
            if (!local || (remote.updatedAt ?? 0) >= (local.updatedAt ?? 0)) {
              map.set(remote.id, remote);
            }
          }
          const merged = Array.from(map.values());
          saveLocalTasks(merged);
          return merged;
        });
      },
      (error) => {
        console.warn('[Firestore] Erro ao carregar tarefas:', error);
      }
    );

    return () => {
      unsub();
    };
  }, [user]);

  // Persiste a lista e propaga para nuvem se autenticado
  const persistAndSyncTask = useCallback(
    async (task: PomoTask) => {
      setRawTasks((prev) => {
        const next = [...prev.filter((t) => t.id !== task.id), task];
        saveLocalTasks(next);
        return next;
      });

      if (user && db && isFirebaseConfigured) {
        try {
          const taskRef = doc(db, 'artifacts', appId, 'users', user.uid, 'tasks', task.id);
          await setDoc(taskRef, toFirestoreTask(task));
        } catch (err) {
          console.error('[Firestore] Falha ao salvar tarefa:', err);
        }
      }

      triggerDebouncedGoogleSync();
    },
    [user, triggerDebouncedGoogleSync]
  );

  const createTask = useCallback(
    async (
      title: string,
      estimatedPomos = DEFAULT_TASK_POMOS,
      notes?: string,
      opts?: { dueDate?: string; dueTime?: string }
    ): Promise<PomoTask> => {
      const active = rawTasksRef.current.filter((t) => !t.deleted && !t.done);
      const maxOrder = active.reduce((max, t) => Math.max(max, t.order ?? 0), -1);
      const newTask = createPomoTask({
        title,
        estimatedPomos,
        notes,
        dueDate: opts?.dueDate,
        dueTime: opts?.dueTime,
        order: maxOrder + 1
      });

      await persistAndSyncTask(newTask);
      showToast('Tarefa criada.');
      return newTask;
    },
    [persistAndSyncTask, showToast]
  );

  const saveTask = useCallback(
    async (task: PomoTask) => {
      const updated: PomoTask = {
        ...task,
        updatedAt: Date.now()
      };
      await persistAndSyncTask(updated);
    },
    [persistAndSyncTask]
  );

  const updateTasksBatch = useCallback(
    async (updatedTasks: PomoTask[]) => {
      if (updatedTasks.length === 0) return;
      const byId = new Map<string, PomoTask>();
      for (const task of updatedTasks) {
        byId.set(task.id, task);
      }

      const appliedTasks: PomoTask[] = [];
      setRawTasks((prev) => {
        const next = prev.map((existing) => {
          if (existing.deleted) return existing;
          const replacement = byId.get(existing.id);
          if (!replacement) return existing;
          appliedTasks.push(replacement);
          return replacement;
        });
        rawTasksRef.current = next;
        saveLocalTasks(next);
        return next;
      });

      if (user && db && isFirebaseConfigured && appliedTasks.length > 0) {
        const activeDb = db;
        try {
          await Promise.all(
            appliedTasks.map((t) => {
              const taskRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'tasks', t.id);
              return setDoc(taskRef, toFirestoreTask(t));
            })
          );
        } catch (err) {
          console.error('[Firestore] Falha ao atualizar tarefas em lote:', err);
        }
      }

      triggerDebouncedGoogleSync();
    },
    [user, triggerDebouncedGoogleSync]
  );

  const updateTask = useCallback(
    async (
      taskId: string,
      updates: Partial<Pick<PomoTask, 'title' | 'notes' | 'estimatedPomos' | 'dueDate' | 'dueTime'>>
    ) => {
      const existing = rawTasksRef.current.find((t) => t.id === taskId);
      if (!existing) return;

      const cleanNotes = updates.notes !== undefined ? updates.notes.trim().slice(0, 1000) : undefined;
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
      const updated: PomoTask = {
        ...baseExisting,
        ...(updates.title !== undefined ? { title: updates.title.trim().slice(0, 200) } : {}),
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
          ? {
              estimatedPomos: Math.min(
                MAX_TASK_POMOS,
                Math.max(MIN_TASK_POMOS, Math.round(updates.estimatedPomos))
              )
            }
          : {}),
        updatedAt: Date.now()
      };

      await persistAndSyncTask(updated);
      showToast('Tarefa atualizada.');
    },
    [persistAndSyncTask, showToast]
  );

  const deleteTask = useCallback(
    async (taskId: string) => {
      const existing = rawTasksRef.current.find((t) => t.id === taskId);
      if (!existing) return;

      const tombstone: PomoTask = {
        ...existing,
        deleted: true,
        updatedAt: Date.now()
      };

      await persistAndSyncTask(tombstone);
      showToast('Tarefa excluída.');
    },
    [persistAndSyncTask, showToast]
  );

  const toggleTaskDone = useCallback(
    async (taskId: string) => {
      const existing = rawTasksRef.current.find((t) => t.id === taskId);
      if (!existing) return;

      const nextDone = !existing.done;
      const now = Date.now();
      const { doneAt: _prevDoneAt, ...baseExisting } = existing;
      const updated: PomoTask = {
        ...baseExisting,
        done: nextDone,
        ...(nextDone ? { doneAt: now } : {}),
        updatedAt: now
      };

      await persistAndSyncTask(updated);
      showToast(nextDone ? 'Tarefa concluída!' : 'Tarefa reaberta.');
    },
    [persistAndSyncTask, showToast]
  );

  const reorderTasks = useCallback(
    async (orderedTaskIds: string[]) => {
      const now = Date.now();
      const idToOrder = new Map<string, number>();
      orderedTaskIds.forEach((id, idx) => idToOrder.set(id, idx));

      const updatedTasks: PomoTask[] = [];

      setRawTasks((prev) => {
        const next = prev.map((t) => {
          if (idToOrder.has(t.id)) {
            const nextT: PomoTask = {
              ...t,
              order: idToOrder.get(t.id)!,
              updatedAt: now
            };
            updatedTasks.push(nextT);
            return nextT;
          }
          return t;
        });
        saveLocalTasks(next);
        return next;
      });

      if (user && db && isFirebaseConfigured) {
        try {
          await Promise.all(
            updatedTasks.map((t) => {
              const taskRef = doc(db!, 'artifacts', appId, 'users', user.uid, 'tasks', t.id);
              return setDoc(taskRef, toFirestoreTask(t));
            })
          );
        } catch (err) {
          console.error('[Firestore] Falha ao reordenar tarefas:', err);
        }
      }
    },
    [user]
  );

  const incrementTaskEstimate = useCallback(
    async (taskId: string, delta = 1) => {
      const existing = rawTasksRef.current.find((t) => t.id === taskId);
      if (!existing) return;

      const nextEstimate = Math.min(MAX_TASK_POMOS, existing.estimatedPomos + delta);
      if (nextEstimate === existing.estimatedPomos) return;

      const updated: PomoTask = {
        ...existing,
        estimatedPomos: nextEstimate,
        updatedAt: Date.now()
      };

      await persistAndSyncTask(updated);
      showToast(`+${delta} pomo adicionado à estimativa.`);
    },
    [persistAndSyncTask, showToast]
  );

  const getAllTasksWithDeleted = useCallback(() => rawTasksRef.current, []);

  // Tarefas não deletadas
  const tasks = useMemo(() => rawTasks.filter((t) => !t.deleted), [rawTasks]);

  // Tarefas ativas ordenadas: atrasadas e de hoje primeiro, depois por data, depois ordem manual
  const activeTasks = useMemo(() => sortActiveTasks(tasks.filter((t) => !t.done)), [tasks]);

  // Tarefas concluídas ordenadas por término mais recente
  const completedTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.done)
        .sort((a, b) => (b.doneAt ?? b.updatedAt) - (a.doneAt ?? a.updatedAt)),
    [tasks]
  );

  const linkableTasks = useMemo(() => getLinkableTasks(tasks), [tasks]);

  const value = useMemo(
    () => ({
      tasks,
      activeTasks,
      completedTasks,
      linkableTasks,
      createTask,
      saveTask,
      updateTasksBatch,
      updateTask,
      deleteTask,
      toggleTaskDone,
      reorderTasks,
      incrementTaskEstimate,
      getAllTasksWithDeleted,
      isSyncingGoogle,
      googleSyncError,
      needsGoogleReconnect,
      syncWithGoogle,
      reconnectGoogleTasks,
      connectGoogleTasks,
      disconnectGoogleTasks,
      pendingListConflict,
      resolveListConflict
    }),
    [
      tasks,
      activeTasks,
      completedTasks,
      linkableTasks,
      createTask,
      saveTask,
      updateTasksBatch,
      updateTask,
      deleteTask,
      toggleTaskDone,
      reorderTasks,
      incrementTaskEstimate,
      getAllTasksWithDeleted,
      isSyncingGoogle,
      googleSyncError,
      needsGoogleReconnect,
      syncWithGoogle,
      reconnectGoogleTasks,
      connectGoogleTasks,
      disconnectGoogleTasks,
      pendingListConflict,
      resolveListConflict
    ]
  );

  return <TasksContext.Provider value={value}>{children}</TasksContext.Provider>;
};

export const useTasks = (): TasksContextType => {
  const context = useContext(TasksContext);
  if (!context) {
    throw new Error('useTasks deve ser utilizado dentro de um TasksProvider');
  }
  return context;
};
