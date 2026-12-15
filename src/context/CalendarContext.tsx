import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useHabits } from '@/context/HabitsContext';
import { toDateKey } from '@/lib/dateUtils';
import {
  CALENDAR_READONLY_SCOPE,
  canSyncGoogleInBackground,
  clearCalendarToken,
  classifyGoogleTasksError,
  formatGoogleCalendarError,
  getCalendarToken,
  isNativeSignInCanceled
} from '@/lib/googleTasksAuth';
import {
  MAX_CALENDAR_IDS,
  getDayTimeBounds,
  listCalendars,
  listEvents,
  sanitizeCalendarIds,
  selectDefaultCalendarIds,
  type GoogleCalendarEvent,
  type GoogleCalendarSummary
} from '@/lib/googleCalendarApi';
import {
  clearCalendarState,
  loadCalendarState,
  saveCalendarState,
  type StoredCalendarState
} from '@/lib/storage';
import {
  appId,
  db,
  deleteDoc,
  doc,
  isFirebaseConfigured,
  onSnapshot,
  setDoc
} from '@/lib/firebase';

const MEMORY_CACHE_TTL_MS = 5 * 60_000;

interface DateCacheEntry {
  events: GoogleCalendarEvent[];
  fetchedAt: number;
  calendarIdsKey: string;
}

interface CalendarContextType {
  enabled: boolean;
  calendarIds: string[];
  calendars: GoogleCalendarSummary[];
  lastSyncAt?: number;
  isLoadingCalendars: boolean;
  isLoadingEvents: boolean;
  error: string | null;
  needsAuth: boolean;
  getEventsForDate: (dateKey: string) => GoogleCalendarEvent[];
  fetchEventsForDate: (dateKey: string, opts?: { interactive?: boolean; force?: boolean }) => Promise<boolean>;
  connectCalendar: () => Promise<boolean>;
  refreshCalendars: (opts?: { interactive?: boolean }) => Promise<boolean>;
  toggleCalendarId: (calendarId: string) => Promise<void>;
  disconnectCalendar: () => Promise<void>;
}

const CalendarContext = createContext<CalendarContextType | undefined>(undefined);

function buildInitialState(): {
  stored: StoredCalendarState | null;
  initialCache: Record<string, DateCacheEntry>;
} {
  const stored = loadCalendarState();
  const initialCache: Record<string, DateCacheEntry> = {};

  if (stored?.enabled && stored.todayCache) {
    const todayKey = toDateKey(new Date());
    if (stored.todayCache.dateKey === todayKey) {
      initialCache[todayKey] = {
        events: stored.todayCache.events,
        fetchedAt: stored.todayCache.fetchedAt,
        calendarIdsKey: stored.calendarIds.join('|')
      };
    }
  }

  return { stored, initialCache };
}

export const CalendarProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, showToast } = useHabits();

  const initialRef = useRef<ReturnType<typeof buildInitialState> | null>(null);
  if (!initialRef.current) {
    initialRef.current = buildInitialState();
  }

  const [enabled, setEnabled] = useState<boolean>(() => Boolean(initialRef.current?.stored?.enabled));
  const [calendarIds, setCalendarIds] = useState<string[]>(
    () => initialRef.current?.stored?.calendarIds ?? []
  );
  const [calendars, setCalendars] = useState<GoogleCalendarSummary[]>(
    () => initialRef.current?.stored?.calendars ?? []
  );
  const [updatedAt, setUpdatedAt] = useState<number>(() => initialRef.current?.stored?.updatedAt ?? 0);
  const [lastSyncAt, setLastSyncAt] = useState<number | undefined>(
    () => initialRef.current?.stored?.lastSyncAt
  );
  const [eventsCache, setEventsCache] = useState<Record<string, DateCacheEntry>>(
    () => initialRef.current?.initialCache ?? {}
  );
  const [isLoadingCalendars, setIsLoadingCalendars] = useState(false);
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);

  const stateRef = useRef({
    enabled,
    calendarIds,
    calendars,
    updatedAt,
    lastSyncAt,
    eventsCache
  });
  stateRef.current = { enabled, calendarIds, calendars, updatedAt, lastSyncAt, eventsCache };

  const inFlightDatesRef = useRef<Set<string>>(new Set());

  const persistLocal = useCallback(
    (next: {
      enabled: boolean;
      calendarIds: string[];
      calendars: GoogleCalendarSummary[];
      updatedAt: number;
      lastSyncAt?: number;
      todayCache?: StoredCalendarState['todayCache'];
    }) => {
      if (!next.enabled) {
        clearCalendarState();
        return;
      }
      const existingTodayCache =
        next.todayCache ??
        (() => {
          const todayKey = toDateKey(new Date());
          const entry = stateRef.current.eventsCache[todayKey];
          if (!entry) return undefined;
          return {
            dateKey: todayKey,
            events: entry.events,
            fetchedAt: entry.fetchedAt
          };
        })();

      saveCalendarState({
        enabled: true,
        calendarIds: next.calendarIds,
        calendars: next.calendars,
        updatedAt: next.updatedAt,
        ...(next.lastSyncAt ? { lastSyncAt: next.lastSyncAt } : {}),
        ...(existingTodayCache ? { todayCache: existingTodayCache } : {})
      });
    },
    []
  );

  const saveRemotePref = useCallback(
    async (ids: string[], ts: number) => {
      if (!user || !db || !isFirebaseConfigured) return;
      try {
        const prefRef = doc(db, 'artifacts', appId, 'users', user.uid, 'prefs', 'calendar');
        await setDoc(prefRef, {
          calendarIds: sanitizeCalendarIds(ids),
          updatedAt: ts
        });
        localStorage.setItem(`mono_cal_migrated_${user.uid}`, '1');
      } catch (err) {
        console.warn('[Firestore] Falha ao salvar prefs/calendar:', err);
      }
    },
    [user]
  );

  const fetchEventsForDate = useCallback(
    async (dateKey: string, opts?: { interactive?: boolean; force?: boolean }): Promise<boolean> => {
      const current = stateRef.current;
      if (!current.enabled) return false;
      if (current.calendarIds.length === 0) {
        setEventsCache((prev) => ({
          ...prev,
          [dateKey]: { events: [], fetchedAt: Date.now(), calendarIdsKey: '' }
        }));
        return true;
      }

      const idsKey = current.calendarIds.join('|');
      const existing = current.eventsCache[dateKey];
      const fresh =
        existing &&
        existing.calendarIdsKey === idsKey &&
        Date.now() - existing.fetchedAt < MEMORY_CACHE_TTL_MS;

      if (!opts?.force && fresh) {
        return true;
      }

      const interactive = opts?.interactive ?? false;
      if (!interactive && !canSyncGoogleInBackground([CALENDAR_READONLY_SCOPE])) {
        setNeedsAuth(true);
        return false;
      }

      if (inFlightDatesRef.current.has(dateKey)) {
        return false;
      }

      inFlightDatesRef.current.add(dateKey);
      setIsLoadingEvents(true);
      setError(null);

      try {
        const token = await getCalendarToken({ interactive });
        const { timeMin, timeMax } = getDayTimeBounds(dateKey);

        const results = await Promise.allSettled(
          current.calendarIds.map((calId) => listEvents(token, calId, timeMin, timeMax))
        );

        const merged: GoogleCalendarEvent[] = [];
        let firstError: unknown = null;
        let anySucceeded = false;

        for (const r of results) {
          if (r.status === 'fulfilled') {
            anySucceeded = true;
            merged.push(...r.value);
          } else if (!firstError) {
            firstError = r.reason;
          }
        }

        if (!anySucceeded && firstError) {
          throw firstError;
        }

        const fetchedAt = Date.now();
        setNeedsAuth(false);
        setLastSyncAt(fetchedAt);
        setEventsCache((prev) => ({
          ...prev,
          [dateKey]: {
            events: merged,
            fetchedAt,
            calendarIdsKey: idsKey
          }
        }));

        // Cache em localStorage APENAS para o dia de hoje (para abrir offline)
        const todayKey = toDateKey(new Date());
        const latest = stateRef.current;
        if (latest.enabled) {
          persistLocal({
            enabled: true,
            calendarIds: latest.calendarIds,
            calendars: latest.calendars,
            updatedAt: latest.updatedAt,
            lastSyncAt: fetchedAt,
            ...(dateKey === todayKey
              ? { todayCache: { dateKey, events: merged, fetchedAt } }
              : {})
          });
        }

        return true;
      } catch (err: unknown) {
        if (isNativeSignInCanceled(err)) {
          return false;
        }
        const kind = classifyGoogleTasksError(err);
        if (kind === 'consent_required' || kind === 'session_expired') {
          setNeedsAuth(true);
        }
        const msg = formatGoogleCalendarError(err);
        if (msg) {
          setError(msg);
          if (interactive) {
            showToast(msg);
          }
        }
        return false;
      } finally {
        inFlightDatesRef.current.delete(dateKey);
        setIsLoadingEvents(inFlightDatesRef.current.size > 0);
      }
    },
    [persistLocal, showToast]
  );

  const connectCalendar = useCallback(async (): Promise<boolean> => {
    setIsLoadingCalendars(true);
    setError(null);

    try {
      const token = await getCalendarToken({ interactive: true });
      const fetchedCalendars = await listCalendars(token);
      const existingIds = stateRef.current.calendarIds;
      const validExisting = existingIds.filter((id) => fetchedCalendars.some((c) => c.id === id));
      const nextIds =
        validExisting.length > 0 ? validExisting : selectDefaultCalendarIds(fetchedCalendars);
      const now = Date.now();

      stateRef.current = {
        ...stateRef.current,
        enabled: true,
        calendarIds: nextIds,
        calendars: fetchedCalendars,
        updatedAt: now
      };

      setEnabled(true);
      setCalendars(fetchedCalendars);
      setCalendarIds(nextIds);
      setUpdatedAt(now);
      setNeedsAuth(false);

      persistLocal({
        enabled: true,
        calendarIds: nextIds,
        calendars: fetchedCalendars,
        updatedAt: now
      });
      await saveRemotePref(nextIds, now);

      const todayKey = toDateKey(new Date());
      await fetchEventsForDate(todayKey, { interactive: false, force: true });

      showToast('Google Agenda conectado.');
      return true;
    } catch (err: unknown) {
      if (isNativeSignInCanceled(err)) {
        return false;
      }
      const msg = formatGoogleCalendarError(err);
      if (msg) {
        setError(msg);
        showToast(msg);
      }
      return false;
    } finally {
      setIsLoadingCalendars(false);
    }
  }, [fetchEventsForDate, persistLocal, saveRemotePref, showToast]);

  const refreshCalendars = useCallback(
    async (opts?: { interactive?: boolean }): Promise<boolean> => {
      if (!stateRef.current.enabled) return false;
      setIsLoadingCalendars(true);
      setError(null);

      try {
        const token = await getCalendarToken({ interactive: opts?.interactive ?? true });
        const fetchedCalendars = await listCalendars(token);
        const currentIds = stateRef.current.calendarIds;
        const stillExisting = currentIds.filter((id) => fetchedCalendars.some((c) => c.id === id));
        const nextIds =
          stillExisting.length > 0 || currentIds.length === 0
            ? stillExisting
            : selectDefaultCalendarIds(fetchedCalendars);
        const now = Date.now();

        stateRef.current = {
          ...stateRef.current,
          calendars: fetchedCalendars,
          calendarIds: nextIds,
          updatedAt: now
        };

        setCalendars(fetchedCalendars);
        setCalendarIds(nextIds);
        setUpdatedAt(now);
        setNeedsAuth(false);
        setEventsCache({});

        persistLocal({
          enabled: true,
          calendarIds: nextIds,
          calendars: fetchedCalendars,
          updatedAt: now,
          lastSyncAt: stateRef.current.lastSyncAt
        });
        await saveRemotePref(nextIds, now);

        await fetchEventsForDate(toDateKey(new Date()), { interactive: false, force: true });
        showToast('Agendas atualizadas.');
        return true;
      } catch (err: unknown) {
        if (isNativeSignInCanceled(err)) {
          return false;
        }
        const msg = formatGoogleCalendarError(err);
        if (msg) {
          setError(msg);
          showToast(msg);
        }
        return false;
      } finally {
        setIsLoadingCalendars(false);
      }
    },
    [fetchEventsForDate, persistLocal, saveRemotePref, showToast]
  );

  const toggleCalendarId = useCallback(
    async (calendarId: string): Promise<void> => {
      const current = stateRef.current;
      if (!current.enabled) return;

      const exists = current.calendarIds.includes(calendarId);
      let nextIds: string[];
      if (exists) {
        nextIds = current.calendarIds.filter((id) => id !== calendarId);
      } else {
        if (current.calendarIds.length >= MAX_CALENDAR_IDS) {
          showToast(`Limite de ${MAX_CALENDAR_IDS} agendas selecionadas atingido.`);
          return;
        }
        nextIds = sanitizeCalendarIds([...current.calendarIds, calendarId]);
      }

      const now = Date.now();
      stateRef.current = {
        ...stateRef.current,
        calendarIds: nextIds,
        updatedAt: now,
        eventsCache: {}
      };
      setCalendarIds(nextIds);
      setUpdatedAt(now);
      setEventsCache({});

      persistLocal({
        enabled: true,
        calendarIds: nextIds,
        calendars: current.calendars,
        updatedAt: now,
        lastSyncAt: current.lastSyncAt,
        todayCache: undefined
      });
      await saveRemotePref(nextIds, now);
    },
    [persistLocal, saveRemotePref, showToast]
  );

  const disconnectCalendar = useCallback(async (): Promise<void> => {
    clearCalendarToken();
    clearCalendarState();

    stateRef.current = {
      enabled: false,
      calendarIds: [],
      calendars: [],
      updatedAt: 0,
      lastSyncAt: undefined,
      eventsCache: {}
    };

    setEnabled(false);
    setCalendarIds([]);
    setCalendars([]);
    setUpdatedAt(0);
    setLastSyncAt(undefined);
    setEventsCache({});
    setError(null);
    setNeedsAuth(false);

    if (user && db && isFirebaseConfigured) {
      const prefRef = doc(db, 'artifacts', appId, 'users', user.uid, 'prefs', 'calendar');
      await deleteDoc(prefRef).catch((err) =>
        console.warn('[Firestore] Falha ao excluir doc prefs/calendar:', err)
      );
      localStorage.setItem(`mono_cal_migrated_${user.uid}`, '1');
    }

    showToast('Google Agenda desconectado.');
  }, [user, showToast]);

  // Sincronização da preferência `prefs/calendar` no Firestore
  useEffect(() => {
    if (!user || !db || !isFirebaseConfigured) return;

    const activeDb = db;
    const prefRef = doc(activeDb, 'artifacts', appId, 'users', user.uid, 'prefs', 'calendar');
    const migrationKey = `mono_cal_migrated_${user.uid}`;

    const unsub = onSnapshot(
      prefRef,
      (snapshot) => {
        const hasMigrated = localStorage.getItem(migrationKey) === '1';

        if (snapshot.exists()) {
          localStorage.setItem(migrationKey, '1');
          const data = snapshot.data();
          const remoteIds = sanitizeCalendarIds(data?.calendarIds);
          const remoteUpdatedAt =
            typeof data?.updatedAt === 'number' && Number.isFinite(data.updatedAt) ? data.updatedAt : 0;

          if (remoteUpdatedAt > stateRef.current.updatedAt || !stateRef.current.enabled) {
            const changed =
              !stateRef.current.enabled ||
              remoteIds.join('|') !== stateRef.current.calendarIds.join('|');

            if (changed) {
              stateRef.current = {
                ...stateRef.current,
                enabled: true,
                calendarIds: remoteIds,
                updatedAt: remoteUpdatedAt
              };
              setEnabled(true);
              setCalendarIds(remoteIds);
              setUpdatedAt(remoteUpdatedAt);
              setEventsCache({});
              persistLocal({
                enabled: true,
                calendarIds: remoteIds,
                calendars: stateRef.current.calendars,
                updatedAt: remoteUpdatedAt,
                lastSyncAt: stateRef.current.lastSyncAt
              });
            }
          }
        } else if (!hasMigrated) {
          localStorage.setItem(migrationKey, '1');
          if (stateRef.current.enabled) {
            const ts = stateRef.current.updatedAt || Date.now();
            void setDoc(prefRef, {
              calendarIds: sanitizeCalendarIds(stateRef.current.calendarIds),
              updatedAt: ts
            }).catch((err) => console.warn('[Firestore] Falha ao migrar prefs/calendar:', err));
          }
        } else if (stateRef.current.enabled) {
          // Desconectado em outro aparelho
          clearCalendarToken();
          clearCalendarState();
          setEnabled(false);
          setCalendarIds([]);
          setCalendars([]);
          setUpdatedAt(0);
          setLastSyncAt(undefined);
          setEventsCache({});
          setError(null);
          setNeedsAuth(false);
        }
      },
      (err) => {
        console.warn('[Firestore] Erro no listener prefs/calendar:', err);
      }
    );

    return () => unsub();
  }, [user, persistLocal]);

  const getEventsForDate = useCallback(
    (dateKey: string): GoogleCalendarEvent[] => {
      if (!enabled) return [];
      return eventsCache[dateKey]?.events ?? [];
    },
    [enabled, eventsCache]
  );

  return (
    <CalendarContext.Provider
      value={{
        enabled,
        calendarIds,
        calendars,
        lastSyncAt,
        isLoadingCalendars,
        isLoadingEvents,
        error,
        needsAuth,
        getEventsForDate,
        fetchEventsForDate,
        connectCalendar,
        refreshCalendars,
        toggleCalendarId,
        disconnectCalendar
      }}
    >
      {children}
    </CalendarContext.Provider>
  );
};

export const useCalendar = (): CalendarContextType => {
  const context = useContext(CalendarContext);
  if (!context) {
    throw new Error('useCalendar deve ser utilizado dentro de um CalendarProvider');
  }
  return context;
};
