import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';

// --- Mocks de dependências externas ---

type SnapshotCallback = (snap: { exists: () => boolean; data: () => Record<string, unknown> }) => void;

const mockState = {
  user: { uid: 'user-1' } as { uid: string } | null,
  showToast: vi.fn(),
  snapshotCb: null as SnapshotCallback | null,
  setDoc: vi.fn().mockResolvedValue(undefined),
  deleteDoc: vi.fn().mockResolvedValue(undefined),
  canSyncInBackground: vi.fn(() => true),
  getCalendarToken: vi.fn().mockResolvedValue('tok-123'),
  clearCalendarToken: vi.fn(),
  listCalendars: vi.fn(),
  listEvents: vi.fn(),
  discreet: false
};

vi.mock('@/context/HabitsContext', () => ({
  useHabits: () => ({
    user: mockState.user,
    showToast: mockState.showToast,
    activeHabits: [],
    logs: {},
    progress: {},
    slips: {},
    toggleHabitCompletion: vi.fn(),
    incrementAmount: vi.fn(),
    markSlip: vi.fn(),
    undoSlip: vi.fn()
  })
}));

vi.mock('@/context/TasksContext', () => ({
  useTasks: () => ({
    tasks: [],
    toggleTaskDone: vi.fn()
  })
}));

vi.mock('@/context/SettingsContext', () => ({
  useDiscreet: () => ({ active: mockState.discreet })
}));

vi.mock('@/lib/firebase', () => ({
  appId: 'test-app',
  db: {},
  isFirebaseConfigured: true,
  isNoCredentialsError: () => false,
  isNativeSignInCanceled: () => false,
  NO_GOOGLE_ACCOUNTS_MESSAGE: 'Nenhuma conta Google',
  doc: (...segments: string[]) => ({ path: segments.join('/') }),
  setDoc: (...args: unknown[]) => mockState.setDoc(...args),
  deleteDoc: (...args: unknown[]) => mockState.deleteDoc(...args),
  onSnapshot: (_ref: unknown, cb: SnapshotCallback) => {
    mockState.snapshotCb = cb;
    return () => {
      if (mockState.snapshotCb === cb) mockState.snapshotCb = null;
    };
  }
}));

vi.mock('@/lib/googleTasksAuth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/googleTasksAuth')>();
  return {
    ...actual,
    canSyncCalendarInBackground: () => mockState.canSyncInBackground(),
    getCalendarToken: (opts?: { interactive?: boolean }) => mockState.getCalendarToken(opts),
    clearCalendarToken: () => mockState.clearCalendarToken()
  };
});

vi.mock('@/lib/googleCalendarApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/googleCalendarApi')>();
  return {
    ...actual,
    listCalendars: (...args: unknown[]) => mockState.listCalendars(...args),
    listEvents: (...args: unknown[]) => mockState.listEvents(...args)
  };
});

// --- Harness mínimo de hooks React (sem jsdom) ---

type EffectEntry = {
  deps: unknown[] | undefined;
  create: () => void | (() => void);
  cleanup?: void | (() => void);
};

interface HookSlot {
  value?: unknown;
  deps?: unknown[];
  effect?: EffectEntry;
}

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (!prev || !next || prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

interface MountedComponent<P, R> {
  render: (props: P) => R;
  flushEffects: () => void;
  unmount: () => void;
  current: R;
}

function createComponentHarness<P, R>(
  fn: (props: P) => R,
  contextOverrides: Map<React.Context<unknown>, () => unknown> = new Map()
): MountedComponent<P, R> {
  const slots: HookSlot[] = [];
  let hookIdx = 0;
  let pendingEffects: number[] = [];
  let lastProps: P;
  let rerenderScheduled = false;

  const reactInternals = (
    React as unknown as {
      __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: {
        ReactCurrentDispatcher: { current: Record<string, unknown> | null };
      };
    }
  ).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;

  const dispatcher = {
    useState<T>(init: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
      const idx = hookIdx++;
      if (!slots[idx]) {
        slots[idx] = { value: typeof init === 'function' ? (init as () => T)() : init };
      }
      const setState = (next: T | ((prev: T) => T)) => {
        const prev = slots[idx].value as T;
        const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        if (!Object.is(prev, resolved)) {
          slots[idx].value = resolved;
          rerenderScheduled = true;
        }
      };
      return [slots[idx].value as T, setState];
    },
    useRef<T>(init: T): { current: T } {
      const idx = hookIdx++;
      if (!slots[idx]) {
        slots[idx] = { value: { current: init } };
      }
      return slots[idx].value as { current: T };
    },
    useCallback<T extends (...args: never[]) => unknown>(cb: T, deps: unknown[]): T {
      const idx = hookIdx++;
      if (!slots[idx] || depsChanged(slots[idx].deps, deps)) {
        slots[idx] = { value: cb, deps };
      }
      return slots[idx].value as T;
    },
    useMemo<T>(factory: () => T, deps: unknown[]): T {
      const idx = hookIdx++;
      if (!slots[idx] || depsChanged(slots[idx].deps, deps)) {
        slots[idx] = { value: factory(), deps };
      }
      return slots[idx].value as T;
    },
    useEffect(create: () => void | (() => void), deps?: unknown[]) {
      const idx = hookIdx++;
      const prev = slots[idx]?.effect;
      if (!prev || depsChanged(prev.deps, deps)) {
        slots[idx] = { effect: { deps, create, cleanup: prev?.cleanup } };
        pendingEffects.push(idx);
      }
    },
    useContext<T>(ctx: React.Context<T>): T {
      const getter = contextOverrides.get(ctx as React.Context<unknown>);
      if (getter) return getter() as T;
      return (ctx as unknown as { _currentValue: T })._currentValue;
    }
  };

  let current!: R;

  const render = (props: P): R => {
    lastProps = props;
    hookIdx = 0;
    rerenderScheduled = false;
    const prev = reactInternals.ReactCurrentDispatcher.current;
    reactInternals.ReactCurrentDispatcher.current = dispatcher;
    try {
      current = fn(props);
      return current;
    } finally {
      reactInternals.ReactCurrentDispatcher.current = prev;
    }
  };

  const flushEffects = () => {
    const toRun = [...pendingEffects];
    pendingEffects = [];
    for (const idx of toRun) {
      const entry = slots[idx].effect;
      if (!entry) continue;
      if (typeof entry.cleanup === 'function') entry.cleanup();
      entry.cleanup = entry.create();
    }
    if (rerenderScheduled) {
      render(lastProps);
      flushEffects();
    }
  };

  const unmount = () => {
    for (const slot of slots) {
      if (slot?.effect && typeof slot.effect.cleanup === 'function') {
        slot.effect.cleanup();
      }
    }
  };

  return {
    render,
    flushEffects,
    unmount,
    get current() {
      return current;
    }
  };
}

// --- Helpers de storage e datas ---

function createLocalStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    }
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

import { CalendarProvider } from '@/context/CalendarContext';
import { DayTimeline } from '@/components/DayTimeline';
import { toDateKey } from '@/lib/dateUtils';
import type { GoogleCalendarEvent, GoogleCalendarSummary } from '@/lib/googleCalendarApi';

const CALENDAR_STORAGE_KEY = 'mono_habits_calendar_v1';

const CAL_A: GoogleCalendarSummary = { id: 'cal-a', summary: 'Pessoal', primary: true, selected: true };
const CAL_B: GoogleCalendarSummary = { id: 'cal-b', summary: 'Trabalho', selected: true };

function makeEvent(calendarId: string, id: string, summary: string, dateKey: string): GoogleCalendarEvent {
  return {
    id,
    summary,
    start: `${dateKey}T10:00:00-03:00`,
    end: `${dateKey}T11:00:00-03:00`,
    allDay: false,
    calendarId
  };
}

async function flushMicrotasks(turns = 5) {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

function seedCalendarStorage(calendarIds: string[], events: GoogleCalendarEvent[], dateKey: string) {
  const now = Date.now();
  localStorage.setItem(
    CALENDAR_STORAGE_KEY,
    JSON.stringify({
      enabled: true,
      calendarIds,
      calendars: [CAL_A, CAL_B],
      updatedAt: now - 10_000,
      lastSyncAt: now - 10_000,
      todayCache: {
        dateKey,
        events,
        fetchedAt: now - 10_000
      }
    })
  );
}

describe('CalendarContext + DayTimeline (sincronização ao alternar agendas)', () => {
  let todayKey: string;
  let tomorrowKey: string;

  beforeEach(() => {
    vi.restoreAllMocks();
    const storage = createLocalStorageMock();
    vi.stubGlobal('localStorage', storage);

    const now = new Date();
    todayKey = toDateKey(now);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    tomorrowKey = toDateKey(tomorrow);

    mockState.user = { uid: 'user-1' };
    mockState.showToast = vi.fn();
    mockState.snapshotCb = null;
    mockState.setDoc = vi.fn().mockResolvedValue(undefined);
    mockState.deleteDoc = vi.fn().mockResolvedValue(undefined);
    mockState.canSyncInBackground = vi.fn(() => true);
    mockState.getCalendarToken = vi.fn().mockResolvedValue('tok-123');
    mockState.clearCalendarToken = vi.fn();
    mockState.listCalendars = vi.fn().mockResolvedValue([CAL_A, CAL_B]);
    mockState.listEvents = vi.fn().mockImplementation(async (_tok: string, calId: string) => {
      if (calId === 'cal-a') return [makeEvent('cal-a', 'ev-a', 'Evento A', todayKey)];
      if (calId === 'cal-b') return [makeEvent('cal-b', 'ev-b', 'Evento B', todayKey)];
      return [];
    });
    mockState.discreet = false;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mountPair(selectedDateKey: string) {
    let providerValue: Record<string, unknown> = {};

    const provider = createComponentHarness(() => {
      const el = CalendarProvider({ children: null }) as React.ReactElement<{
        value: Record<string, unknown>;
      }>;
      providerValue = el.props.value;
      return { value: el.props.value, ctx: el.type as unknown as { _context: React.Context<unknown> } };
    });

    const first = provider.render({});
    const contextOverrides = new Map<React.Context<unknown>, () => unknown>([
      [first.ctx._context, () => providerValue]
    ]);

    const timeline = createComponentHarness(
      (props: { selectedDateKey: string }) =>
        DayTimeline({
          selectedDateKey: props.selectedDateKey,
          now: new Date(),
          onOpenHabitDetail: vi.fn()
        }),
      contextOverrides
    );

    let currentDateKey = selectedDateKey;

    const settle = async (dateKey = currentDateKey) => {
      currentDateKey = dateKey;
      for (let i = 0; i < 6; i++) {
        provider.render({});
        provider.flushEffects();
        timeline.render({ selectedDateKey: currentDateKey });
        timeline.flushEffects();
        await flushMicrotasks(4);
      }
      provider.render({});
      timeline.render({ selectedDateKey: currentDateKey });
    };

    const getCtx = () =>
      providerValue as {
        enabled: boolean;
        calendarIds: string[];
        error: string | null;
        needsAuth: boolean;
        isLoadingEvents: boolean;
        getEventsForDate: (d: string) => GoogleCalendarEvent[];
        fetchEventsForDate: (d: string, opts?: { interactive?: boolean; force?: boolean }) => Promise<boolean>;
        toggleCalendarId: (id: string) => Promise<void>;
        refreshCalendars: (opts?: { interactive?: boolean }) => Promise<boolean>;
      };

    return {
      getCtx,
      settle,
      unmount: () => {
        timeline.unmount();
        provider.unmount();
      }
    };
  }

  it('ao desligar uma de duas agendas ativas, busca novamente automaticamente (interactive: false) e mantém os eventos da outra', async () => {
    seedCalendarStorage(
      ['cal-a', 'cal-b'],
      [makeEvent('cal-a', 'ev-a', 'Evento A', todayKey), makeEvent('cal-b', 'ev-b', 'Evento B', todayKey)],
      todayKey
    );

    const app = mountPair(todayKey);
    await app.settle();

    expect(app.getCtx().getEventsForDate(todayKey).map((e) => e.id)).toEqual(['ev-a', 'ev-b']);
    mockState.listEvents.mockClear();
    mockState.getCalendarToken.mockClear();

    await app.getCtx().toggleCalendarId('cal-b');
    await app.settle();

    expect(app.getCtx().calendarIds).toEqual(['cal-a']);
    expect(mockState.getCalendarToken).toHaveBeenCalledWith({ interactive: false });
    expect(mockState.listEvents).toHaveBeenCalledTimes(1);
    expect(mockState.listEvents.mock.calls[0][1]).toBe('cal-a');
    expect(app.getCtx().getEventsForDate(todayKey).map((e) => e.id)).toEqual(['ev-a']);

    // Não entra em laço de buscas ao re-renderizar
    await app.settle();
    expect(mockState.listEvents).toHaveBeenCalledTimes(1);

    app.unmount();
  });

  it('desligar todas as agendas deixa vazio sem erro e limpa todayCache do localStorage', async () => {
    seedCalendarStorage(['cal-a'], [makeEvent('cal-a', 'ev-a', 'Evento A', todayKey)], todayKey);

    const app = mountPair(todayKey);
    await app.settle();
    mockState.listEvents.mockClear();

    await app.getCtx().toggleCalendarId('cal-a');
    await app.settle();

    expect(app.getCtx().calendarIds).toEqual([]);
    expect(app.getCtx().getEventsForDate(todayKey)).toEqual([]);
    expect(app.getCtx().error).toBeNull();
    expect(mockState.listEvents).not.toHaveBeenCalled();

    const stored = JSON.parse(localStorage.getItem(CALENDAR_STORAGE_KEY) ?? '{}');
    expect(stored.todayCache).toBeUndefined();

    app.unmount();
  });

  it('refreshCalendars com outro dia selecionado rebusca o dia que está na tela (não fica vazio)', async () => {
    seedCalendarStorage(['cal-a'], [makeEvent('cal-a', 'ev-a', 'Evento A', todayKey)], todayKey);
    mockState.listEvents.mockImplementation(async (_tok: string, calId: string, timeMin: string) => {
      const dateKey = timeMin.startsWith(tomorrowKey) ? tomorrowKey : todayKey;
      return [makeEvent(calId, `ev-${calId}-${dateKey}`, `Evento ${dateKey}`, dateKey)];
    });

    const app = mountPair(tomorrowKey);
    await app.settle();

    expect(app.getCtx().getEventsForDate(tomorrowKey)).toHaveLength(1);
    mockState.listEvents.mockClear();

    await app.getCtx().refreshCalendars({ interactive: false });
    await app.settle();

    expect(app.getCtx().getEventsForDate(tomorrowKey)).toHaveLength(1);
    const fetchedTodayOrTomorrow = mockState.listEvents.mock.calls.map((c) => c[2] as string);
    expect(fetchedTodayOrTomorrow.some((t) => t.startsWith(tomorrowKey))).toBe(true);

    app.unmount();
  });

  it('mudança remota (prefs/calendar) rebusca automaticamente; snapshot igual não busca de novo', async () => {
    seedCalendarStorage(
      ['cal-a', 'cal-b'],
      [makeEvent('cal-a', 'ev-a', 'Evento A', todayKey), makeEvent('cal-b', 'ev-b', 'Evento B', todayKey)],
      todayKey
    );

    const app = mountPair(todayKey);
    await app.settle();
    mockState.listEvents.mockClear();

    // Snapshot com a mesma seleção: não deve limpar cache nem buscar de novo
    mockState.snapshotCb?.({
      exists: () => true,
      data: () => ({ calendarIds: ['cal-a', 'cal-b'], updatedAt: Date.now() + 1_000 })
    });
    await app.settle();
    expect(mockState.listEvents).not.toHaveBeenCalled();

    // Snapshot vindo de outro aparelho desligando cal-b
    mockState.snapshotCb?.({
      exists: () => true,
      data: () => ({ calendarIds: ['cal-a'], updatedAt: Date.now() + 2_000 })
    });

    // Imediatamente após mudança remota, todayCache não deve manter eventos da agenda desligada
    const storedAfterRemote = JSON.parse(localStorage.getItem(CALENDAR_STORAGE_KEY) ?? '{}');
    expect(storedAfterRemote.todayCache).toBeUndefined();

    await app.settle();

    expect(app.getCtx().calendarIds).toEqual(['cal-a']);
    expect(mockState.listEvents).toHaveBeenCalledTimes(1);
    expect(mockState.listEvents.mock.calls[0][1]).toBe('cal-a');
    expect(app.getCtx().getEventsForDate(todayKey).map((e) => e.id)).toEqual(['ev-a']);

    app.unmount();
  });

  it('corrida: se a seleção muda com busca em andamento, a última seleção vence e resposta antiga é ignorada', async () => {
    const now = Date.now();
    localStorage.setItem(
      CALENDAR_STORAGE_KEY,
      JSON.stringify({
        enabled: true,
        calendarIds: ['cal-a', 'cal-b'],
        calendars: [CAL_A, CAL_B],
        updatedAt: now - 10_000,
        lastSyncAt: now - 10_000
      })
    );

    const dOldA = deferred<GoogleCalendarEvent[]>();
    const dOldB = deferred<GoogleCalendarEvent[]>();
    const dNewA = deferred<GoogleCalendarEvent[]>();
    let callCount = 0;

    mockState.listEvents.mockImplementation((_tok: string, calId: string) => {
      callCount += 1;
      if (callCount === 1 && calId === 'cal-a') return dOldA.promise;
      if (callCount === 2 && calId === 'cal-b') return dOldB.promise;
      return dNewA.promise;
    });

    const app = mountPair(todayKey);
    // Dispara busca inicial para ['cal-a', 'cal-b'] (fica em andamento)
    await app.settle();
    expect(mockState.listEvents).toHaveBeenCalledTimes(2);

    // Usuário desliga cal-b enquanto a busca antiga ainda não terminou
    await app.getCtx().toggleCalendarId('cal-b');
    await app.settle();

    // A nova busca para ['cal-a'] NÃO pode ter sido descartada por inFlightDatesRef
    expect(mockState.listEvents).toHaveBeenCalledTimes(3);
    expect(mockState.listEvents.mock.calls[2][1]).toBe('cal-a');

    // Nova busca resolve primeiro com evento atualizado de cal-a
    dNewA.resolve([makeEvent('cal-a', 'ev-a-new', 'Evento A Novo', todayKey)]);
    await app.settle();
    expect(app.getCtx().getEventsForDate(todayKey).map((e) => e.id)).toEqual(['ev-a-new']);

    // Resposta antiga resolve DEPOIS: NÃO pode sobrescrever o estado nem o localStorage
    dOldA.resolve([makeEvent('cal-a', 'ev-a-old', 'Evento A Antigo', todayKey)]);
    dOldB.resolve([makeEvent('cal-b', 'ev-b-old', 'Evento B Antigo', todayKey)]);
    await app.settle();

    expect(app.getCtx().getEventsForDate(todayKey).map((e) => e.id)).toEqual(['ev-a-new']);
    const stored = JSON.parse(localStorage.getItem(CALENDAR_STORAGE_KEY) ?? '{}');
    expect(stored.todayCache?.events?.map((e: GoogleCalendarEvent) => e.id)).toEqual(['ev-a-new']);

    app.unmount();
  });

  it('se a busca falhar ao alternar agenda, exibe erro e não entra em laço', async () => {
    seedCalendarStorage(
      ['cal-a', 'cal-b'],
      [makeEvent('cal-a', 'ev-a', 'Evento A', todayKey), makeEvent('cal-b', 'ev-b', 'Evento B', todayKey)],
      todayKey
    );

    const app = mountPair(todayKey);
    await app.settle();

    mockState.listEvents.mockClear();
    mockState.listEvents.mockRejectedValue(new Error('Falha de rede'));

    await app.getCtx().toggleCalendarId('cal-b');
    await app.settle();

    expect(app.getCtx().error).toBeTruthy();
    expect(mockState.listEvents).toHaveBeenCalledTimes(1);

    // Re-render não entra em laço de buscas
    await app.settle();
    expect(mockState.listEvents).toHaveBeenCalledTimes(1);

    app.unmount();
  });
});
