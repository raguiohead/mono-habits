import { sanitizeHabitDescription } from '@/lib/habitDescription';
import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { type Habit, type LogsMap, type ProgressMap, type GracesMap, type SlipsMap, type TabType, type SyncStatus, type PomoSession } from '@/types/habit';
import { logUsage } from '@/lib/usageClient';
import { useSettings } from '@/context/SettingsContext';
import { GRACE_BLOCK_MESSAGE, addGrace, getGraceBlock, graceRemaining, isGraced, monthKeyOf, removeGrace } from '@/lib/graces';
import { isDataReady, mergeSessions, sortSessions } from '@/lib/pomo';
import { sanitizeHabitCover, withSanitizedCover } from '@/lib/covers';
import { normalizeReminderTime, withSanitizedReminderTime } from '@/lib/habitReminders';
import { normalizePeriod } from '@/lib/periods';
import { applyWeeklyTargetChange } from '@/lib/weekly';
import { addSlip, canSlipOn, normalizeKind, removeSlip } from '@/lib/avoid';
import { addDismissal, getGoalLock, normalizePomoGoal, shouldAutoComplete } from '@/lib/pomoGoals';
import {
  evaluateAmountCompletion,
  getProgress,
  normalizeAmountGoal,
  setProgress as setProgressValue,
  withNormalizedAmountGoal
} from '@/lib/amountGoals';
import { toDateKey, addDays } from '@/lib/dateUtils';
import { newHabitId } from '@/lib/ids';
import {
  DEFAULT_HABITS,
  loadLocalHabits,
  saveLocalHabits,
  loadLocalLogs,
  saveLocalLogs,
  loadLocalProgress,
  saveLocalProgress,
  getStoredTheme,
  setStoredTheme,
  loadLocalPomoSessions,
  saveLocalPomoSessions,
  clearLocalAccountData,
  getLastSyncedUid,
  setLastSyncedUid,
  evaluateInitialCloudSync,
  loadGoalDismissals,
  saveGoalDismissals,
  loadLocalGraces,
  saveLocalGraces,
  loadLocalSlips,
  saveLocalSlips
} from '@/lib/storage';
import {
  auth,
  db,
  appId,
  isFirebaseConfigured,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  deleteUser,
  reauthenticateWithPopup,
  signInWithCredential,
  reauthenticateWithCredential,
  getNativeGoogleCredential,
  isNativeSignInCanceled,
  isNoCredentialsError,
  NO_GOOGLE_ACCOUNTS_MESSAGE,
  nativeSignOut,
  deleteAllCloudData,
  deletePomoSessionsCloud,
  restorePomoSessionsCloud,
  wipeDeviceDataAndReload,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  type User
} from '@/lib/firebase';

/** Ação opcional do toast (ex.: Desfazer) */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface HabitsContextType {
  // Tema
  darkMode: boolean;
  toggleDarkMode: () => void;

  // Autenticação & Nuvem
  user: User | null;
  authLoading: boolean;
  syncState: SyncStatus;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  clearDeviceData: () => void;

  // Dados
  habits: Habit[];
  activeHabits: Habit[];
  logs: LogsMap;
  progress: ProgressMap;
  graces: GracesMap;
  slips: SlipsMap;
  pomoSessions: PomoSession[];
  initialLoaded: boolean;
  /**
   * Dados prontos para gravações automáticas: autenticação resolvida e, com conta conectada,
   * a sincronização inicial da nuvem já aplicada. Antes disso, um registro local seria
   * sobrescrito pelos dados remotos.
   */
  dataReady: boolean;

  // Navegação
  selectedDateKey: string;
  setSelectedDateKey: (key: string) => void;
  weekOffset: number;
  setWeekOffset: React.Dispatch<React.SetStateAction<number>>;
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;

  // Ações CRUD
  saveHabit: (habitData: Omit<Habit, 'id' | 'createdAt'> & { id?: string; createdAt?: number }) => Promise<void>;
  toggleHabitCompletion: (habitId: string, dateKey?: string) => Promise<void>;
  /** Registra um escorregão em um hábito a evitar (o dia vira falha e a ofensiva recomeça). Com toast de desfazer. */
  markSlip: (habitId: string, dateKey: string) => Promise<boolean>;
  /** Desfaz o escorregão */
  undoSlip: (habitId: string, dateKey: string) => Promise<boolean>;
  /** Usa um dia de graça do hábito no dia (valida janela, agendamento e cota). Retorna true se aplicou. */
  applyGrace: (habitId: string, dateKey: string) => Promise<boolean>;
  /** Desfaz o dia de graça e devolve a cota */
  undoGrace: (habitId: string, dateKey: string) => Promise<boolean>;
  /** Marca como concluído de forma idempotente (nunca desmarca). Retorna true se mudou algo. */
  completeHabit: (habitId: string, dateKey: string) => Promise<boolean>;
  /** Soma (ou subtrai) um valor ao progresso diário de um hábito de quantidade/tempo */
  incrementAmount: (habitId: string, dateKey: string, delta: number) => Promise<void>;
  /** Define o valor exato do progresso diário de um hábito de quantidade/tempo */
  setAmount: (habitId: string, dateKey: string, value: number) => Promise<void>;
  toggleHideTitle: (habit: Habit) => Promise<void>;
  toggleArchiveHabit: (habit: Habit) => Promise<void>;
  deleteHabit: (habitId: string) => Promise<void>;
  seedStarterHabits: () => Promise<void>;
  savePomoSession: (session: PomoSession) => Promise<void>;
  clearPomoHistory: () => Promise<void>;

  // Notificações
  toastMessage: string | null;
  toastAction: ToastAction | null;
  showToast: (msg: string, action?: ToastAction) => void;
  dismissToast: () => void;
}

const HabitsContext = createContext<HabitsContextType | undefined>(undefined);

export const HabitsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { settings, discreet } = useSettings();
  const discreetRef = useRef(discreet);
  discreetRef.current = discreet;
  const [darkMode, setDarkMode] = useState<boolean>(() => getStoredTheme());
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [syncState, setSyncState] = useState<SyncStatus>(isFirebaseConfigured ? 'connecting' : 'offline');

  // Estado dos hábitos e logs (inicia com localStorage)
  const [habits, setHabits] = useState<Habit[]>(() => loadLocalHabits());
  const [logs, setLogs] = useState<LogsMap>(() => loadLocalLogs());
  const logsRef = useRef<LogsMap>(logs);
  logsRef.current = logs;
  const [progress, setProgress] = useState<ProgressMap>(() => loadLocalProgress());
  const progressRef = useRef<ProgressMap>(progress);
  progressRef.current = progress;
  const [slips, setSlips] = useState<SlipsMap>(() => loadLocalSlips());
  const slipsRef = useRef<SlipsMap>(slips);
  slipsRef.current = slips;
  const [graces, setGraces] = useState<GracesMap>(() => loadLocalGraces());
  const gracesRef = useRef<GracesMap>(graces);
  gracesRef.current = graces;
  const habitsRef = useRef<Habit[]>(habits);
  habitsRef.current = habits;
  const goalDismissalsRef = useRef(loadGoalDismissals());
  const [pomoSessions, setPomoSessions] = useState<PomoSession[]>(() => sortSessions(loadLocalPomoSessions()));
  const pomoSessionsRef = useRef<PomoSession[]>(pomoSessions);
  pomoSessionsRef.current = pomoSessions;
  const pendingPomoDeleteRef = useRef<Promise<void>>(Promise.resolve());
  const [initialLoaded, setInitialLoaded] = useState<boolean>(false);
  // Conta cuja sincronização inicial com a nuvem já foi aplicada
  const [syncedUid, setSyncedUid] = useState<string | null>(null);

  // Navegação e datas
  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<TabType>('today');

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [toastAction, setToastAction] = useState<ToastAction | null>(null);
  const toastSeq = useRef(0);

  const dismissToast = useCallback(() => {
    toastSeq.current += 1; // invalida o temporizador do toast atual
    setToastMessage(null);
    setToastAction(null);
  }, []);

  // Só o toast mais recente é fechado pelo seu temporizador; com ação (ex.: Desfazer) dura mais
  const showToast = useCallback((msg: string, action?: ToastAction) => {
    const id = ++toastSeq.current;
    setToastMessage(msg);
    setToastAction(action ?? null);
    setTimeout(() => {
      if (toastSeq.current === id) {
        setToastMessage(null);
        setToastAction(null);
      }
    }, action ? 6000 : 3200);
  }, []);

  // Alternar Dark Mode e sincronizar com DOM e localStorage
  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      setStoredTheme(next);
      if (next) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Inicialização de Autenticação Firebase
  useEffect(() => {
    const activeAuth = auth;
    if (!isFirebaseConfigured || !activeAuth) {
      setAuthLoading(false);
      setSyncState('offline');
      setInitialLoaded(true);
      return;
    }

    let isMounted = true;

    // Sem login anônimo: o provedor está desligado no Firebase (cada visita gerava um erro 400).
    // Sem conta Google, tudo fica no aparelho; a nuvem só entra depois do login.
    const unsubscribe = onAuthStateChanged(activeAuth, (currentUser) => {
      if (!isMounted) return;
      setUser(currentUser);
      setAuthLoading(false);
      if (currentUser) {
        setSyncState('synced');
      } else {
        setSyncState('offline');
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const syncUnsubsRef = useRef<Array<() => void>>([]);
  const suppressSyncRef = useRef(false);
  const [syncEpoch, setSyncEpoch] = useState(0);

  const stopSyncListeners = useCallback(() => {
    suppressSyncRef.current = true;
    for (const unsub of syncUnsubsRef.current) {
      try {
        unsub();
      } catch {
        /* ignora */
      }
    }
    syncUnsubsRef.current = [];
  }, []);

  // Sincronização em tempo real com Firestore quando autenticado
  useEffect(() => {
    const activeDb = db;
    if (!user || !activeDb || !isFirebaseConfigured) {
      // Sem Firebase conectado: garante que estado reflete localStorage
      setInitialLoaded(true);
      return;
    }

    suppressSyncRef.current = false;
    const lastSyncedUid = getLastSyncedUid();
    const isDifferentAccount = lastSyncedUid !== null && lastSyncedUid !== user.uid;

    if (isDifferentAccount) {
      // M1: o aparelho tinha dados de outra conta: descarta antes de sincronizar a nova
      clearLocalAccountData();
      setHabits([]);
      setLogs({});
      progressRef.current = {};
      setProgress({});
      setGraces({});
      setSlips({});
      setPomoSessions([]);
      goalDismissalsRef.current = {};
    }

    const initialLocal = isDifferentAccount
      ? {
          habits: [] as Habit[],
          logs: {} as LogsMap,
          progress: {} as ProgressMap,
          graces: {} as GracesMap,
          slips: {} as SlipsMap,
          pomoSessions: [] as PomoSession[]
        }
      : {
          habits: loadLocalHabits(),
          logs: loadLocalLogs(),
          progress: loadLocalProgress(),
          graces: loadLocalGraces(),
          slips: loadLocalSlips(),
          pomoSessions: loadLocalPomoSessions()
        };

    const pendingInitial: Partial<{
      habits: Habit[];
      logs: LogsMap;
      progress: ProgressMap;
      graces: GracesMap;
      slips: SlipsMap;
      pomoSessions: PomoSession[];
    }> = {};
    let initialResolved = false;

    const applyRemoteHabits = (remoteHabits: Habit[]) => {
      setHabits(remoteHabits);
      saveLocalHabits(remoteHabits);
    };
    const applyRemoteLogs = (remoteLogs: LogsMap) => {
      logsRef.current = remoteLogs;
      setLogs(remoteLogs);
      saveLocalLogs(remoteLogs);
    };
    const applyRemoteProgress = (remoteProgress: ProgressMap) => {
      progressRef.current = remoteProgress;
      setProgress(remoteProgress);
      saveLocalProgress(remoteProgress);
    };
    const applyRemoteGraces = (remoteGraces: GracesMap) => {
      setGraces(remoteGraces);
      saveLocalGraces(remoteGraces);
    };
    const applyRemoteSlips = (remoteSlips: SlipsMap) => {
      setSlips(remoteSlips);
      saveLocalSlips(remoteSlips);
    };
    const applyRemotePomo = (remotePomo: PomoSession[]) => {
      const sorted = sortSessions(remotePomo);
      pomoSessionsRef.current = sorted;
      setPomoSessions(sorted);
      saveLocalPomoSessions(sorted);
    };

    const markSynced = () => {
      setInitialLoaded(true);
      setSyncedUid(user.uid);
    };

    const tryResolveInitialSync = () => {
      if (initialResolved || suppressSyncRef.current) return;
      if (
        !pendingInitial.habits ||
        !pendingInitial.logs ||
        !pendingInitial.progress ||
        !pendingInitial.graces ||
        !pendingInitial.slips ||
        !pendingInitial.pomoSessions
      ) {
        return;
      }
      initialResolved = true;

      const decision = evaluateInitialCloudSync({
        currentUid: user.uid,
        lastSyncedUid,
        remoteCounts: {
          habits: pendingInitial.habits.length,
          logs: Object.keys(pendingInitial.logs).length,
          progress: Object.keys(pendingInitial.progress).length,
          graces: Object.keys(pendingInitial.graces).length,
          slips: Object.keys(pendingInitial.slips).length,
          pomoSessions: pendingInitial.pomoSessions.length
        },
        localCounts: {
          habits: initialLocal.habits.length,
          logs: Object.keys(initialLocal.logs).length,
          progress: Object.keys(initialLocal.progress).length,
          graces: Object.keys(initialLocal.graces).length,
          slips: Object.keys(initialLocal.slips).length,
          pomoSessions: initialLocal.pomoSessions.length
        }
      });

      setLastSyncedUid(user.uid);

      if (decision.migrateLocalToCloud) {
        // Conta nova/vazia como um todo e dados locais pertencem a este aparelho/usuário: migra uma única vez
        initialLocal.habits.forEach((h) => {
          const docRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'habits', h.id);
          setDoc(docRef, h).catch((err) => console.warn('[Firestore] Falha ao migrar hábito:', err));
        });
        Object.entries(initialLocal.logs).forEach(([dateKey, ids]) => {
          const logRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'logs', dateKey);
          setDoc(logRef, { date: dateKey, completedHabitIds: ids, updatedAt: Date.now() }).catch((err) =>
            console.warn('[Firestore] Falha ao migrar log:', err)
          );
        });
        Object.entries(initialLocal.progress).forEach(([dateKey, values]) => {
          if (!Object.keys(values).length) return;
          const pRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'progress', dateKey);
          setDoc(pRef, { date: dateKey, values, updatedAt: Date.now() }).catch((err) =>
            console.warn('[Firestore] Falha ao migrar progresso:', err)
          );
        });
        Object.entries(initialLocal.graces).forEach(([dateKey, ids]) => {
          if (!ids.length) return;
          const gRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'graces', dateKey);
          setDoc(gRef, { date: dateKey, habitIds: ids, updatedAt: Date.now() }).catch((err) =>
            console.warn('[Firestore] Falha ao migrar dia de graça:', err)
          );
        });
        Object.entries(initialLocal.slips).forEach(([dateKey, ids]) => {
          if (!ids.length) return;
          const sRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'slips', dateKey);
          setDoc(sRef, { date: dateKey, habitIds: ids, updatedAt: Date.now() }).catch((err) =>
            console.warn('[Firestore] Falha ao migrar escorregão:', err)
          );
        });
        initialLocal.pomoSessions.forEach((s) => {
          const sRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'pomoSessions', s.id);
          setDoc(sRef, s).catch((err) => console.warn('[Firestore] Falha ao migrar sessão Pomo:', err));
        });
        setHabits(initialLocal.habits);
        logsRef.current = initialLocal.logs;
        setLogs(initialLocal.logs);
        progressRef.current = initialLocal.progress;
        setProgress(initialLocal.progress);
        setGraces(initialLocal.graces);
        setSlips(initialLocal.slips);
        setPomoSessions(sortSessions(initialLocal.pomoSessions));
      } else {
        applyRemoteHabits(pendingInitial.habits);
        applyRemoteLogs(pendingInitial.logs);
        applyRemoteProgress(pendingInitial.progress);
        applyRemoteGraces(pendingInitial.graces);
        applyRemoteSlips(pendingInitial.slips);
        applyRemotePomo(pendingInitial.pomoSessions);
      }

      markSynced();
      setSyncState('synced');
    };

    const habitsCol = collection(activeDb, 'artifacts', appId, 'users', user.uid, 'habits');
    const logsCol = collection(activeDb, 'artifacts', appId, 'users', user.uid, 'logs');
    const progressCol = collection(activeDb, 'artifacts', appId, 'users', user.uid, 'progress');
    const slipsCol = collection(activeDb, 'artifacts', appId, 'users', user.uid, 'slips');
    const gracesCol = collection(activeDb, 'artifacts', appId, 'users', user.uid, 'graces');
    const pomoCol = collection(activeDb, 'artifacts', appId, 'users', user.uid, 'pomoSessions');

    // Listener de Hábitos
    const unsubHabits = onSnapshot(
      habitsCol,
      (snapshot) => {
        if (suppressSyncRef.current) return;
        const remoteHabits: Habit[] = [];
        snapshot.forEach((docSnap) => {
          remoteHabits.push(
            withNormalizedAmountGoal(withSanitizedReminderTime(withSanitizedCover({ id: docSnap.id, ...(docSnap.data() as Omit<Habit, 'id'>) })))
          );
        });
        remoteHabits.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

        if (!initialResolved) {
          pendingInitial.habits = remoteHabits;
          tryResolveInitialSync();
          return;
        }
        applyRemoteHabits(remoteHabits);
        setSyncState('synced');
      },
      (error) => {
        console.warn('[Firestore] Erro ao carregar hábitos:', error);
        initialResolved = true;
        setSyncState('offline');
        markSynced();
      }
    );

    // Listener de Logs
    const unsubLogs = onSnapshot(
      logsCol,
      (snapshot) => {
        if (suppressSyncRef.current) return;
        const remoteLogs: LogsMap = {};
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          remoteLogs[docSnap.id] = Array.isArray(data.completedHabitIds)
            ? data.completedHabitIds
            : [];
        });

        if (!initialResolved) {
          pendingInitial.logs = remoteLogs;
          tryResolveInitialSync();
          return;
        }
        applyRemoteLogs(remoteLogs);
        setSyncState('synced');
      },
      (error) => {
        console.warn('[Firestore] Erro ao carregar logs:', error);
        initialResolved = true;
        setSyncState('offline');
        markSynced();
      }
    );

    // Listener de Progresso (quantidade/tempo — um documento por dia, como os logs)
    const unsubProgress = onSnapshot(
      progressCol,
      (snapshot) => {
        if (suppressSyncRef.current) return;
        const remoteProgress: ProgressMap = {};
        snapshot.forEach((docSnap) => {
          const values = docSnap.data().values;
          if (!values || typeof values !== 'object' || Array.isArray(values)) return;
          const clean: Record<string, number> = {};
          for (const [hid, val] of Object.entries(values as Record<string, unknown>)) {
            if (hid.length > 0 && typeof val === 'number' && Number.isFinite(val) && val > 0) {
              clean[hid] = Math.round(val);
            }
          }
          if (Object.keys(clean).length > 0) remoteProgress[docSnap.id] = clean;
        });

        if (!initialResolved) {
          pendingInitial.progress = remoteProgress;
          tryResolveInitialSync();
          return;
        }
        applyRemoteProgress(remoteProgress);
        setSyncState('synced');
      },
      (error) => {
        console.warn('[Firestore] Erro ao carregar progresso:', error);
        initialResolved = true;
        markSynced();
      }
    );

    // Listener de Escorregões (um documento por dia, como os logs)
    const unsubSlips = onSnapshot(
      slipsCol,
      (snapshot) => {
        if (suppressSyncRef.current) return;
        const remote: SlipsMap = {};
        snapshot.forEach((docSnap) => {
          const ids = docSnap.data().habitIds;
          if (Array.isArray(ids) && ids.length > 0) remote[docSnap.id] = ids;
        });

        if (!initialResolved) {
          pendingInitial.slips = remote;
          tryResolveInitialSync();
          return;
        }
        applyRemoteSlips(remote);
      },
      (error) => {
        console.warn('[Firestore] Erro ao carregar escorregões:', error);
        initialResolved = true;
        markSynced();
      }
    );

    // Listener de Dias de Graça (um documento por dia, como os logs)
    const unsubGraces = onSnapshot(
      gracesCol,
      (snapshot) => {
        if (suppressSyncRef.current) return;
        const remote: GracesMap = {};
        snapshot.forEach((docSnap) => {
          const ids = docSnap.data().habitIds;
          if (Array.isArray(ids) && ids.length > 0) remote[docSnap.id] = ids;
        });

        if (!initialResolved) {
          pendingInitial.graces = remote;
          tryResolveInitialSync();
          return;
        }
        applyRemoteGraces(remote);
      },
      (error) => {
        console.warn('[Firestore] Erro ao carregar dias de graça:', error);
        initialResolved = true;
        markSynced();
      }
    );

    // Listener de Sessões Pomo (M1: não envia sessões locais a cada snapshot; apenas na migração inicial de conta vazia)
    const unsubPomo = onSnapshot(
      pomoCol,
      (snapshot) => {
        if (suppressSyncRef.current) return;
        const remote: PomoSession[] = [];
        snapshot.forEach((docSnap) => {
          remote.push({ id: docSnap.id, ...(docSnap.data() as Omit<PomoSession, 'id'>) });
        });

        if (!initialResolved) {
          pendingInitial.pomoSessions = remote;
          tryResolveInitialSync();
          return;
        }
        applyRemotePomo(remote);
      },
      (error) => {
        console.warn('[Firestore] Erro ao carregar sessões Pomo:', error);
        initialResolved = true;
        markSynced();
      }
    );

    syncUnsubsRef.current = [unsubHabits, unsubLogs, unsubProgress, unsubGraces, unsubSlips, unsubPomo];

    return () => {
      stopSyncListeners();
    };
  }, [user, syncEpoch, stopSyncListeners]);

  // Login com Conta Google
  const loginWithGoogle = async () => {
    if (!isFirebaseConfigured || !auth) {
      showToast('Configure as variáveis do Firebase no .env para ativar a nuvem.');
      return;
    }
    try {
      if (Capacitor.isNativePlatform()) {
        await signInWithCredential(auth, await getNativeGoogleCredential());
      } else {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await signInWithPopup(auth, provider);
      }
      showToast('Conta Google conectada e sincronizada!');
    } catch (error: any) {
      console.error('[Google Auth Error]', error);
      if (isNoCredentialsError(error)) {
        showToast(NO_GOOGLE_ACCOUNTS_MESSAGE);
      } else if (Capacitor.isNativePlatform() && isNativeSignInCanceled(error)) {
        // Cancelamento pelo usuário permanece silencioso
      } else if (error?.code === 'auth/popup-blocked') {
        showToast('Pop-up bloqueado pelo navegador. Habilite pop-ups para fazer login.');
      } else if (error?.code === 'auth/unauthorized-domain') {
        showToast('Domínio não autorizado no Firebase Console. Adicione este domínio nas configurações de autenticação.');
      } else {
        showToast(`Erro na autenticação: ${error?.message || 'Tente novamente.'}`);
      }
    }
  };

  // Apaga sessão (Firebase + IndexedDB), dados locais e recarrega para zerar todo o estado em memória
  const clearDeviceData = useCallback(() => {
    stopSyncListeners();
    void wipeDeviceDataAndReload();
  }, [stopSyncListeners]);

  const logout = async () => {
    if (!auth) return;
    stopSyncListeners();
    try {
      if (Capacitor.isNativePlatform()) await nativeSignOut();
      await signOut(auth);
    } catch (err) {
      console.error('Erro ao sair:', err);
      suppressSyncRef.current = false;
      setSyncEpoch((n) => n + 1);
      showToast('Não foi possível encerrar a sessão. Tente novamente.');
      return;
    }
    // Os dados continuam na nuvem. Limpamos o espelho local e o IndexedDB para que a próxima pessoa
    // que usar este navegador não veja nem migre estes hábitos para outra conta.
    clearDeviceData();
  };

  // Exclui a conta: reautentica, cancela listeners (evita re-migração), apaga em lote na nuvem, remove o usuário e limpa o aparelho
  const deleteAccount = async () => {
    const currentUser = auth?.currentUser;
    if (!auth || !currentUser) return;
    try {
      // Contas Google exigem login recente para exclusão
      if (Capacitor.isNativePlatform()) {
        await reauthenticateWithCredential(currentUser, await getNativeGoogleCredential());
      } else {
        await reauthenticateWithPopup(currentUser, new GoogleAuthProvider());
      }
      stopSyncListeners();
      await deleteAllCloudData(currentUser.uid);
      await deleteUser(currentUser);
    } catch (error: any) {
      console.error('[Delete Account Error]', error);
      suppressSyncRef.current = false;
      setSyncEpoch((n) => n + 1);
      if (isNoCredentialsError(error)) {
        showToast(NO_GOOGLE_ACCOUNTS_MESSAGE);
      } else if (
        error.code === 'auth/popup-closed-by-user' ||
        error.code === 'auth/cancelled-popup-request' ||
        (Capacitor.isNativePlatform() && isNativeSignInCanceled(error))
      ) {
        showToast('Exclusão cancelada. Confirme sua conta Google para continuar.');
      } else if (error.code === 'auth/popup-blocked') {
        showToast('Pop-up bloqueado pelo navegador. Habilite pop-ups e tente novamente.');
      } else {
        showToast('Não foi possível excluir a conta. Tente novamente.');
      }
      return;
    }
    clearDeviceData();
  };

  // Salvar Hábito (Criação ou Edição)
  const saveHabit = async (habitData: Omit<Habit, 'id' | 'createdAt'> & { id?: string; createdAt?: number }) => {
    const id = habitData.id || newHabitId();
    let quotaFailed = false;
    const kind = normalizeKind(habitData.kind);
    // Hábito a evitar não tem meta do Pomo, meta de quantidade nem meta semanal; pomoGoal e amountGoal são exclusivos
    const pomoGoal = kind !== 'avoid' ? normalizePomoGoal(habitData.pomoGoal) : undefined;
    const amountGoal = kind !== 'avoid' && !pomoGoal ? normalizeAmountGoal(habitData.amountGoal) : undefined;
    const newHabit: Habit = {
      id,
      title: habitData.title.trim(),
      category: habitData.category?.trim() || 'Geral',
      icon: habitData.icon || 'target',
      hideTitle: Boolean(habitData.hideTitle),
      // Só grava quando há texto (sem undefined/vazio). O setDoc abaixo substitui o documento,
      // então apagar a descrição a remove de fato do Firestore.
      ...(sanitizeHabitDescription(habitData.description)
        ? { description: sanitizeHabitDescription(habitData.description) }
        : {}),
      // Capa: só grava quando válida (sem undefined). Como o setDoc substitui o documento,
      // remover a capa a apaga de fato do Firestore.
      ...(sanitizeHabitCover(habitData.cover) ? { cover: sanitizeHabitCover(habitData.cover) } : {}),
      period: normalizePeriod(habitData.period), // o Firestore não aceita undefined
      // Lembrete por hábito: só grava quando válido e não for hábito a evitar (sem undefined para o Firestore)
      ...(normalizeKind(habitData.kind) !== 'avoid' && normalizeReminderTime(habitData.reminderTime)
        ? { reminderTime: normalizeReminderTime(habitData.reminderTime) }
        : {}),
      // Só grava quando em destaque (sem undefined para o Firestore)
      ...(habitData.featured ? { featured: true } : {}),
      // Só grava 'avoid' (padrão 'build' fica ausente, como nos dados antigos)
      ...(kind === 'avoid' ? { kind: 'avoid' as const } : {}),
      frequency: [...habitData.frequency].sort(),
      archived: Boolean(habitData.archived),
      createdAt: habitData.createdAt || Date.now(),
      // Só inclui quando há meta válida: o Firestore não aceita undefined
      ...(pomoGoal ? { pomoGoal } : {}),
      ...(amountGoal ? { amountGoal } : {}),
      // Meta semanal: só inclui quando houver (sem undefined). Mudar a meta vale a partir da próxima semana;
      // sem meta (dias fixos) os campos somem e `frequency` volta a valer.
      ...applyWeeklyTargetChange(
        habitsRef.current.find((h) => h.id === id),
        kind === 'avoid' ? undefined : habitData.weeklyTarget,
        new Date()
      )
    };

    // Cota do localStorage: se não couber com a capa, salva o hábito sem ela (nada mais é perdido)
    if (newHabit.cover) {
      const current = habitsRef.current;
      const probe = current.some((h) => h.id === id)
        ? current.map((h) => (h.id === id ? newHabit : h))
        : [...current, newHabit];
      if (!saveLocalHabits(probe)) {
        delete newHabit.cover;
        showToast('Sem espaço no aparelho para a imagem de capa. O hábito foi salvo sem capa.');
        quotaFailed = true;
      }
    }

    // 1. Atualiza estado e localStorage (Local-First)
    setHabits((prev) => {
      const existingIdx = prev.findIndex((h) => h.id === id);
      let updated: Habit[];
      if (existingIdx >= 0) {
        updated = [...prev];
        updated[existingIdx] = newHabit;
      } else {
        updated = [...prev, newHabit];
      }
      saveLocalHabits(updated);
      return updated;
    });
    // Só a contagem do tipo, nunca o nome (e só com o consentimento de estatísticas)
    if (!habitData.id) logUsage('habit_created', { kind: newHabit.kind === 'avoid' ? 'avoid' : 'build' });

    // 2. Sincroniza com o Firestore se conectado
    if (user && db && isFirebaseConfigured) {
      try {
        const habitRef = doc(db, 'artifacts', appId, 'users', user.uid, 'habits', id);
        await setDoc(habitRef, newHabit);
      } catch (err) {
        console.error('Falha ao salvar no Firestore:', err);
      }
    }

    if (!quotaFailed) showToast(habitData.id ? 'Hábito atualizado.' : 'Novo hábito criado.');
  };

  // Grava o progresso numérico do dia (local primeiro, depois nuvem)
  const persistProgress = async (next: ProgressMap, dateKey: string) => {
    progressRef.current = next;
    setProgress(next);
    saveLocalProgress(next);
    if (user && db && isFirebaseConfigured) {
      try {
        const pRef = doc(db, 'artifacts', appId, 'users', user.uid, 'progress', dateKey);
        const dayValues = next[dateKey];
        if (dayValues && Object.keys(dayValues).length > 0) {
          await setDoc(pRef, { date: dateKey, values: dayValues, updatedAt: Date.now() });
        } else {
          await deleteDoc(pRef);
        }
      } catch (err) {
        console.error('Falha ao salvar progresso no Firestore:', err);
      }
    }
  };

  // Grava os dias de graça (local primeiro, depois nuvem) para o dia alterado
  const persistGraces = async (next: GracesMap, dateKey: string) => {
    gracesRef.current = next;
    setGraces(next);
    saveLocalGraces(next);
    if (user && db && isFirebaseConfigured) {
      try {
        const gRef = doc(db, 'artifacts', appId, 'users', user.uid, 'graces', dateKey);
        if (next[dateKey]?.length) {
          await setDoc(gRef, { date: dateKey, habitIds: next[dateKey], updatedAt: Date.now() });
        } else {
          await deleteDoc(gRef);
        }
      } catch (err) {
        console.error('Falha ao salvar dia de graça no Firestore:', err);
      }
    }
  };

  // Grava os escorregões (local primeiro, depois nuvem) para o dia alterado
  const persistSlips = async (next: SlipsMap, dateKey: string) => {
    slipsRef.current = next;
    setSlips(next);
    saveLocalSlips(next);
    if (user && db && isFirebaseConfigured) {
      try {
        const sRef = doc(db, 'artifacts', appId, 'users', user.uid, 'slips', dateKey);
        if (next[dateKey]?.length) {
          await setDoc(sRef, { date: dateKey, habitIds: next[dateKey], updatedAt: Date.now() });
        } else {
          await deleteDoc(sRef);
        }
      } catch (err) {
        console.error('Falha ao salvar escorregão no Firestore:', err);
      }
    }
  };

  // Registrar um escorregão: o dia vira falha e a ofensiva recomeça. O toast oferece desfazer.
  const markSlip = async (habitId: string, dateKey: string): Promise<boolean> => {
    const habit = habitsRef.current.find((h) => h.id === habitId);
    if (!habit || !canSlipOn(habit, dateKey, new Date())) return false;
    const next = addSlip(slipsRef.current, dateKey, habitId);
    if (next === slipsRef.current) return false;
    showToast('Tudo bem. Amanhã é um novo dia.', {
      label: 'Desfazer',
      onClick: () => void undoSlip(habitId, dateKey, true)
    });
    await persistSlips(next, dateKey);
    return true;
  };

  // Desfazer o escorregão (silencioso quando vem do botão do toast, que já fecha o aviso)
  const undoSlip = async (habitId: string, dateKey: string, fromToast = false): Promise<boolean> => {
    const next = removeSlip(slipsRef.current, dateKey, habitId);
    if (next === slipsRef.current) return false;
    showToast(fromToast ? 'Registro desfeito. Você segue limpo.' : 'Registro desfeito.');
    await persistSlips(next, dateKey);
    return true;
  };

  // Usar dia de graça: perdoa um dia perdido sem quebrar a ofensiva (não conta como concluído)
  const applyGrace = async (habitId: string, dateKey: string): Promise<boolean> => {
    const habit = habitsRef.current.find((h) => h.id === habitId);
    if (!habit) return false;
    const block = getGraceBlock({
      habit,
      dateKey,
      today: new Date(),
      logs: logsRef.current,
      graces: gracesRef.current,
      perMonth: settings.graceDaysPerMonth
    });
    if (block) {
      showToast(GRACE_BLOCK_MESSAGE[block]);
      return false;
    }
    const next = addGrace(gracesRef.current, dateKey, habitId);
    const left = graceRemaining(habitId, monthKeyOf(dateKey), next, settings.graceDaysPerMonth);
    showToast(`Dia de graça usado. Restam ${left} de ${settings.graceDaysPerMonth} neste mês.`);
    await persistGraces(next, dateKey);
    return true;
  };

  // Desfazer o dia de graça devolve a cota
  const undoGrace = async (habitId: string, dateKey: string): Promise<boolean> => {
    const next = removeGrace(gracesRef.current, dateKey, habitId);
    if (next === gracesRef.current) return false;
    showToast('Dia de graça desfeito.');
    await persistGraces(next, dateKey);
    return true;
  };

  // Marcar como concluído (idempotente). Usa um ref para que chamadas em sequência, como ao
  // aplicar a fila da notificação, enxerguem as anteriores sem esperar a renderização.
  const completeHabit = async (habitId: string, dateKey: string): Promise<boolean> => {
    const current = logsRef.current[dateKey] || [];
    if (current.includes(habitId)) return false;
    // Hábito a evitar não se "conclui": só registra escorregões
    if (habitsRef.current.find((h) => h.id === habitId)?.kind === 'avoid') return false;
    // Hábito com meta do Pomo só conclui depois de cumprida a meta (vale também para a notificação)
    const target = habitsRef.current.find((h) => h.id === habitId);
    if (target && getGoalLock(target, pomoSessionsRef.current, dateKey)) return false;
    // Concluir de verdade um dia perdoado devolve a cota do dia de graça
    if (isGraced(gracesRef.current, dateKey, habitId)) {
      void persistGraces(removeGrace(gracesRef.current, dateKey, habitId), dateKey);
    }
    // Se concluído externamente (ex.: ação da notificação), preenche o progresso até a meta
    if (target?.amountGoal && getProgress(progressRef.current, dateKey, habitId) < target.amountGoal.target) {
      const filled = setProgressValue(
        progressRef.current,
        dateKey,
        habitId,
        target.amountGoal.target,
        target.amountGoal.target
      );
      void persistProgress(filled, dateKey);
    }
    const updatedCompleted = [...current, habitId];
    logsRef.current = { ...logsRef.current, [dateKey]: updatedCompleted };

    setLogs((prev) => {
      const next = { ...prev, [dateKey]: updatedCompleted };
      saveLocalLogs(next);
      return next;
    });

    if (user && db && isFirebaseConfigured) {
      try {
        const logRef = doc(db, 'artifacts', appId, 'users', user.uid, 'logs', dateKey);
        await setDoc(logRef, {
          date: dateKey,
          completedHabitIds: updatedCompleted,
          updatedAt: Date.now()
        });
      } catch (err) {
        console.error('Falha ao salvar log no Firestore:', err);
      }
    }
    return true;
  };

  // Remove um hábito dos logs do dia (usado quando o progresso cai abaixo da meta)
  const uncompleteHabit = async (habitId: string, dateKey: string): Promise<boolean> => {
    const current = logsRef.current[dateKey] || [];
    if (!current.includes(habitId)) return false;
    const updatedCompleted = current.filter((id) => id !== habitId);
    logsRef.current = { ...logsRef.current, [dateKey]: updatedCompleted };

    setLogs((prev) => {
      const next = { ...prev, [dateKey]: updatedCompleted };
      saveLocalLogs(next);
      return next;
    });

    if (user && db && isFirebaseConfigured) {
      try {
        const logRef = doc(db, 'artifacts', appId, 'users', user.uid, 'logs', dateKey);
        await setDoc(logRef, {
          date: dateKey,
          completedHabitIds: updatedCompleted,
          updatedAt: Date.now()
        });
      } catch (err) {
        console.error('Falha ao salvar log no Firestore:', err);
      }
    }
    return true;
  };

  // Define o progresso numérico de um hábito de quantidade/tempo e sincroniza conclusão em logs
  const setAmount = async (habitId: string, dateKey: string, value: number) => {
    const habit = habitsRef.current.find((h) => h.id === habitId);
    if (!habit?.amountGoal || habit.kind === 'avoid') return;

    const nextProgress = setProgressValue(progressRef.current, dateKey, habitId, value, habit.amountGoal.target);
    const nextValue = getProgress(nextProgress, dateKey, habitId);
    const wasComplete = (logsRef.current[dateKey] || []).includes(habitId);
    const transition = evaluateAmountCompletion(habit, nextValue, wasComplete);

    const ops: Promise<unknown>[] = [];
    if (nextProgress !== progressRef.current) {
      ops.push(persistProgress(nextProgress, dateKey));
    }
    if (transition === 'complete') {
      ops.push(completeHabit(habitId, dateKey));
    } else if (transition === 'uncomplete') {
      ops.push(uncompleteHabit(habitId, dateKey));
    }
    if (ops.length > 0) await Promise.all(ops);
  };

  // Incrementa ou decrementa o progresso numérico de um hábito de quantidade/tempo
  const incrementAmount = async (habitId: string, dateKey: string, delta: number) => {
    const habit = habitsRef.current.find((h) => h.id === habitId);
    if (!habit?.amountGoal || habit.kind === 'avoid') return;
    const currentValue = getProgress(progressRef.current, dateKey, habitId);
    await setAmount(habitId, dateKey, currentValue + delta);
  };

  // Alternar Conclusão do Hábito
  const toggleHabitCompletion = async (habitId: string, dateKey = selectedDateKey) => {
    const target = habitsRef.current.find((h) => h.id === habitId);
    // Hábito a evitar não tem check-in: a ação dele é o escorregão
    if (target?.kind === 'avoid') return;

    // Hábito de quantidade/tempo: incompleto preenche até a meta; completo zera
    if (target?.amountGoal) {
      const exists = (logsRef.current[dateKey] || []).includes(habitId);
      await setAmount(habitId, dateKey, exists ? 0 : target.amountGoal.target);
      return;
    }

    const currentCompleted = logsRef.current[dateKey] || [];
    const exists = currentCompleted.includes(habitId);
    const updatedCompleted = exists
      ? currentCompleted.filter((id) => id !== habitId)
      : [...currentCompleted, habitId];

    // Marcar um hábito com meta do Pomo exige a meta cumprida no dia
    if (!exists) {
      const lock = target ? getGoalLock(target, pomoSessionsRef.current, dateKey) : null;
      if (lock) {
        showToast(`Cumpra a meta do Pomo para marcar este hábito (${lock.label}).`);
        return;
      }
      // Concluir de verdade um dia perdoado devolve a cota do dia de graça
      if (isGraced(gracesRef.current, dateKey, habitId)) {
        void persistGraces(removeGrace(gracesRef.current, dateKey, habitId), dateKey);
      }
    }

    // Desmarcar um hábito com meta do Pomo: o Pomo não o remarca de novo neste dia
    if (exists && target?.pomoGoal) {
      goalDismissalsRef.current = addDismissal(goalDismissalsRef.current, dateKey, habitId, new Date());
      saveGoalDismissals(goalDismissalsRef.current);
    }

    // Atualização otimista local
    logsRef.current = { ...logsRef.current, [dateKey]: updatedCompleted };
    setLogs((prev) => {
      const next = { ...prev, [dateKey]: updatedCompleted };
      saveLocalLogs(next);
      return next;
    });

    // Sincroniza com Firestore
    if (user && db && isFirebaseConfigured) {
      try {
        const logRef = doc(db, 'artifacts', appId, 'users', user.uid, 'logs', dateKey);
        await setDoc(logRef, {
          date: dateKey,
          completedHabitIds: updatedCompleted,
          updatedAt: Date.now()
        });
      } catch (err) {
        console.error('Falha ao salvar log no Firestore:', err);
      }
    }
  };

  // Alternar Visibilidade do Nome
  const toggleHideTitle = async (habit: Habit) => {
    const nextState = !habit.hideTitle;
    const updatedHabit = { ...habit, hideTitle: nextState };

    setHabits((prev) => {
      const next = prev.map((h) => (h.id === habit.id ? updatedHabit : h));
      saveLocalHabits(next);
      return next;
    });

    if (user && db && isFirebaseConfigured) {
      try {
        const habitRef = doc(db, 'artifacts', appId, 'users', user.uid, 'habits', habit.id);
        await setDoc(habitRef, updatedHabit);
      } catch (err) {
        console.error('Erro ao atualizar no Firestore:', err);
      }
    }

    showToast(nextState ? 'Nome do hábito ocultado.' : 'Nome do hábito visível.');
  };

  // Alternar Arquivamento
  const toggleArchiveHabit = async (habit: Habit) => {
    const nextArchived = !habit.archived;
    const updatedHabit = { ...habit, archived: nextArchived };

    setHabits((prev) => {
      const next = prev.map((h) => (h.id === habit.id ? updatedHabit : h));
      saveLocalHabits(next);
      return next;
    });

    if (user && db && isFirebaseConfigured) {
      try {
        const habitRef = doc(db, 'artifacts', appId, 'users', user.uid, 'habits', habit.id);
        await setDoc(habitRef, updatedHabit);
      } catch (err) {
        console.error('Erro ao arquivar no Firestore:', err);
      }
    }

    showToast(nextArchived ? 'Hábito arquivado.' : 'Hábito restaurado.');
  };

  // Excluir Hábito
  const deleteHabit = async (habitId: string) => {
    setHabits((prev) => {
      const next = prev.filter((h) => h.id !== habitId);
      saveLocalHabits(next);
      return next;
    });

    if (user && db && isFirebaseConfigured) {
      try {
        const habitRef = doc(db, 'artifacts', appId, 'users', user.uid, 'habits', habitId);
        await deleteDoc(habitRef);
      } catch (err) {
        console.error('Erro ao deletar no Firestore:', err);
      }
    }

    showToast('Hábito excluído permanentemente.');
  };

  // Meta do Pomo: ao atingir a meta do hábito vinculado, marca o hábito automaticamente
  const applyPomoGoal = async (session: PomoSession, allSessions: PomoSession[]) => {
    if (session.kind !== 'focus' || !session.habitId) return;
    const habit = habitsRef.current.find((h) => h.id === session.habitId);
    if (!habit?.pomoGoal) return;
    const dateKey = toDateKey(new Date(session.startedAt));
    const should = shouldAutoComplete({
      goal: habit.pomoGoal,
      habitId: habit.id,
      sessions: allSessions,
      dateKey,
      completedIds: logsRef.current[dateKey] || [],
      dismissedIds: goalDismissalsRef.current[dateKey] || []
    });
    if (!should) return;
    if (await completeHabit(habit.id, dateKey)) {
      showToast(
        habit.hideTitle || discreetRef.current
          ? 'Meta do Pomo atingida: hábito concluído.'
          : `Meta do Pomo atingida: ${habit.title} concluído.`
      );
    }
  };

  // Registrar sessão do Pomo (concluída ou interrompida)
  const savePomoSession = async (session: PomoSession) => {
    const allSessions = sortSessions([...pomoSessionsRef.current.filter((s) => s.id !== session.id), session]);
    pomoSessionsRef.current = allSessions;
    setPomoSessions((prev) => {
      const next = sortSessions([...prev.filter((s) => s.id !== session.id), session]);
      saveLocalPomoSessions(next);
      return next;
    });

    void applyPomoGoal(session, allSessions);
    if (session.kind === 'focus' && session.completed) logUsage('pomo_completed');

    if (user && db && isFirebaseConfigured) {
      try {
        const sRef = doc(db, 'artifacts', appId, 'users', user.uid, 'pomoSessions', session.id);
        await setDoc(sRef, session);
      } catch (err) {
        console.error('Falha ao salvar sessão Pomo no Firestore:', err);
      }
    }
  };

  // Restaurar sessões removidas (ação Desfazer após limpar histórico)
  const restorePomoSessions = async (removed: PomoSession[]) => {
    if (removed.length === 0) return;
    const merged = mergeSessions(pomoSessionsRef.current, removed);
    pomoSessionsRef.current = merged;
    setPomoSessions(merged);
    saveLocalPomoSessions(merged);
    showToast('Histórico restaurado.');

    if (user && db && isFirebaseConfigured) {
      try {
        await pendingPomoDeleteRef.current;
        await restorePomoSessionsCloud(user.uid, removed);
      } catch (err) {
        console.error('Falha ao restaurar sessões Pomo no Firestore:', err);
        showToast('Não foi possível restaurar o histórico na nuvem.');
      }
    }
  };

  // Limpar todo o histórico do Pomo (local e nuvem, sem afetar o timer em andamento)
  const clearPomoHistory = async () => {
    const removed = [...pomoSessionsRef.current];
    if (removed.length === 0) return;

    pomoSessionsRef.current = [];
    setPomoSessions([]);
    saveLocalPomoSessions([]);

    showToast('Histórico limpo.', {
      label: 'Desfazer',
      onClick: () => void restorePomoSessions(removed)
    });

    if (user && db && isFirebaseConfigured) {
      const uid = user.uid;
      const deleteTask = deletePomoSessionsCloud(
        uid,
        removed.map((s) => s.id)
      ).catch((err) => {
        console.error('Falha ao limpar sessões Pomo no Firestore:', err);
        showToast('Histórico limpo neste aparelho, mas falhou ao sincronizar com a nuvem.');
      });
      pendingPomoDeleteRef.current = deleteTask;
      await deleteTask;
    }
  };

  // Carregar Hábitos de Exemplo
  const seedStarterHabits = async () => {
    // 1. Gera hábitos locais
    const now = Date.now();
    const updatedHabits = [...DEFAULT_HABITS];
    setHabits(updatedHabits);
    saveLocalHabits(updatedHabits);

    // 2. Gera 5 dias de logs simulados
    const sampleLogs: LogsMap = { ...logs };
    const today = new Date();
    for (let i = 1; i <= 5; i++) {
      const pastKey = toDateKey(addDays(today, -i));
      sampleLogs[pastKey] = i % 2 === 0
        ? ['habit-1', 'habit-2', 'habit-3']
        : ['habit-1', 'habit-3', 'habit-4'];
    }
    setLogs(sampleLogs);
    saveLocalLogs(sampleLogs);

    // 3. Salva no Firestore se disponível
    if (user && db && isFirebaseConfigured) {
      try {
        for (const item of updatedHabits) {
          const docRef = doc(db, 'artifacts', appId, 'users', user.uid, 'habits', item.id);
          await setDoc(docRef, item);
        }
        for (let i = 1; i <= 5; i++) {
          const pastKey = toDateKey(addDays(today, -i));
          const logRef = doc(db, 'artifacts', appId, 'users', user.uid, 'logs', pastKey);
          await setDoc(logRef, {
            date: pastKey,
            completedHabitIds: sampleLogs[pastKey],
            updatedAt: now
          });
        }
      } catch (err) {
        console.error('Erro ao sincronizar seed no Firestore:', err);
      }
    }

    showToast('Hábitos de exemplo carregados com sucesso!');
  };

  const activeHabits = useMemo(() => habits.filter((h) => !h.archived), [habits]);
  const dataReady = isDataReady({
    authLoading,
    initialLoaded,
    cloudSync: Boolean(user && db && isFirebaseConfigured),
    uid: user?.uid ?? null,
    syncedUid
  });

  return (
    <HabitsContext.Provider
      value={{
        darkMode,
        toggleDarkMode,
        user,
        authLoading,
        syncState,
        loginWithGoogle,
        logout,
        deleteAccount,
        clearDeviceData,
        habits,
        activeHabits,
        logs,
        progress,
        graces,
        slips,
        pomoSessions,
        initialLoaded,
        dataReady,
        selectedDateKey,
        setSelectedDateKey,
        weekOffset,
        setWeekOffset,
        activeTab,
        setActiveTab,
        saveHabit,
        toggleHabitCompletion,
        completeHabit,
        incrementAmount,
        setAmount,
        markSlip,
        undoSlip,
        applyGrace,
        undoGrace,
        toggleHideTitle,
        toggleArchiveHabit,
        deleteHabit,
        seedStarterHabits,
        savePomoSession,
        clearPomoHistory,
        toastMessage,
        toastAction,
        showToast,
        dismissToast
      }}
    >
      {children}
    </HabitsContext.Provider>
  );
};

export const useHabits = (): HabitsContextType => {
  const context = useContext(HabitsContext);
  if (!context) {
    throw new Error('useHabits deve ser utilizado dentro de um HabitsProvider');
  }
  return context;
};
