import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useHabits } from '@/context/HabitsContext';
import { toDateKey } from '@/lib/dateUtils';
import {
  canSyncCalendarInBackground,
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
  cacheRevision: number;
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
  const [cacheRevision, setCacheRevision] = useState(0);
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

  const selectionVersionRef = useRef(0);
  const inFlightDatesRef = useRef<Map<string, number>>(new Map());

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
      const nextIdsKey = next.calendarIds.join('|');
      const existingTodayCache =
        'todayCache' in next
          ? next.todayCache
          : (() => {
              const todayKey = toDateKey(new Date());
              const entry = stateRef.current.eventsCache[todayKey];
              if (!entry || entry.calendarIdsKey !== nextIdsKey) return undefined;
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
      const requestVersion = selectionVersionRef.current;
      const isStale = () =>
        selectionVersionRef.current !== requestVersion || !stateRef.current.enabled;

      if (current.calendarIds.length === 0) {
        inFlightDatesRef.current.delete(dateKey);
        setIsLoadingEvents(inFlightDatesRef.current.size > 0);
        setError(null);
        const existingEmpty = current.eventsCache[dateKey];
        if (!existingEmpty || existingEmpty.calendarIdsKey !== '' || existingEmpty.events.length > 0) {
          const nextEntry: DateCacheEntry = { events: [], fetchedAt: Date.now(), calendarIdsKey: '' };
          stateRef.current = {
            ...stateRef.current,
            eventsCache: { ...stateRef.current.eventsCache, [dateKey]: nextEntry }
          };
          setEventsCache((prev) => ({
            ...prev,
            [dateKey]: nextEntry
          }));
        }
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
      if (!interactive && !canSyncCalendarInBackground()) {
        setNeedsAuth(true);
        return false;
      }

      if (inFlightDatesRef.current.get(dateKey) === requestVersion) {
        return false;
      }

      inFlightDatesRef.current.set(dateKey, requestVersion);
      setIsLoadingEvents(true);
      setError(null);

      try {
        const token = await getCalendarToken({ interactive });
        if (isStale()) {
          return false;
        }
        const { timeMin, timeMax } = getDayTimeBounds(dateKey);

        const results = await Promise.allSettled(
          current.calendarIds.map((calId) => listEvents(token, calId, timeMin, timeMax))
        );
        if (isStale()) {
          return false;
        }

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
        const nextEntry: DateCacheEntry = {
          events: merged,
          fetchedAt,
          calendarIdsKey: idsKey
        };
        stateRef.current = {
          ...stateRef.current,
          lastSyncAt: fetchedAt,
          eventsCache: { ...stateRef.current.eventsCache, [dateKey]: nextEntry }
        };
        setNeedsAuth(false);
        setLastSyncAt(fetchedAt);
        setEventsCache((prev) => ({
          ...prev,
          [dateKey]: nextEntry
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
        if (isStale()) {
          return false;
        }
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
        if (inFlightDatesRef.current.get(dateKey) === requestVersion) {
          inFlightDatesRef.current.delete(dateKey);
        }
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

      selectionVersionRef.current += 1;
      stateRef.current = {
        ...stateRef.current,
        enabled: true,
        calendarIds: nextIds,
        calendars: fetchedCalendars,
        updatedAt: now,
        eventsCache: {}
      };

      setEnabled(true);
      setCalendars(fetchedCalendars);
      setCalendarIds(nextIds);
      setUpdatedAt(now);
      setEventsCache({});
      setCacheRevision((v) => v + 1);
      setNeedsAuth(false);

      persistLocal({
        enabled: true,
        calendarIds: nextIds,
        calendars: fetchedCalendars,
        updatedAt: now,
        todayCache: undefined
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

        selectionVersionRef.current += 1;
        stateRef.current = {
          ...stateRef.current,
          calendars: fetchedCalendars,
          calendarIds: nextIds,
          updatedAt: now,
          eventsCache: {}
        };

        setCalendars(fetchedCalendars);
        setCalendarIds(nextIds);
        setUpdatedAt(now);
        setNeedsAuth(false);
        setEventsCache({});
        setCacheRevision((v) => v + 1);

        persistLocal({
          enabled: true,
          calendarIds: nextIds,
          calendars: fetchedCalendars,
          updatedAt: now,
          lastSyncAt: stateRef.current.lastSyncAt,
          todayCache: undefined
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
      selectionVersionRef.current += 1;
      stateRef.current = {
        ...stateRef.current,
        calendarIds: nextIds,
        updatedAt: now,
        eventsCache: {}
      };
      setCalendarIds(nextIds);
      setUpdatedAt(now);
      setEventsCache({});
      setCacheRevision((v) => v + 1);
      if (nextIds.length === 0) {
        setError(null);
      }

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

    selectionVersionRef.current += 1;
    inFlightDatesRef.current.clear();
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
    setIsLoadingEvents(false);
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
              selectionVersionRef.current += 1;
              stateRef.current = {
                ...stateRef.current,
                enabled: true,
                calendarIds: remoteIds,
                updatedAt: remoteUpdatedAt,
                eventsCache: {}
              };
              setEnabled(true);
              setCalendarIds(remoteIds);
              setUpdatedAt(remoteUpdatedAt);
              setEventsCache({});
              setCacheRevision((v) => v + 1);
              if (remoteIds.length === 0) {
                setError(null);
              }
              persistLocal({
                enabled: true,
                calendarIds: remoteIds,
                calendars: stateRef.current.calendars,
                updatedAt: remoteUpdatedAt,
                lastSyncAt: stateRef.current.lastSyncAt,
                todayCache: undefined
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
          selectionVersionRef.current += 1;
          inFlightDatesRef.current.clear();
          stateRef.current = {
            enabled: false,
            calendarIds: [],
            calendars: [],
            updatedAt: 0,
            lastSyncAt: undefined,
            eventsCache: {}
          };
          clearCalendarToken();
          clearCalendarState();
          setEnabled(false);
          setCalendarIds([]);
          setCalendars([]);
          setUpdatedAt(0);
          setLastSyncAt(undefined);
          setEventsCache({});
          setIsLoadingEvents(false);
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

  const calendarIdsKey = calendarIds.join('|');

  const getEventsForDate = useCallback(
    (dateKey: string): GoogleCalendarEvent[] => {
      if (!enabled) return [];
      const entry = eventsCache[dateKey];
      if (!entry || entry.calendarIdsKey !== calendarIdsKey) return [];
      return entry.events;
    },
    [enabled, eventsCache, calendarIdsKey]
  );

  return (
    <CalendarContext.Provider
      value={{
        enabled,
        calendarIds,
        calendars,
        cacheRevision,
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
