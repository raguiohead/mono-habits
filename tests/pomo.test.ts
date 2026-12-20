import { describe, it, expect } from 'vitest';
import {
  formatClock,
  isDataReady,
  formatDuration,
  getNextKind,
  summarizeDay,
  clampMinutes,
  sortSessions,
  mergeSessions,
  chunkItems,
  sanitizeSessionForCloud
} from '@/lib/pomo';
import { toDateKey } from '@/lib/dateUtils';
import { type PomoSession } from '@/types/habit';

const make = (over: Partial<PomoSession>): PomoSession => ({
  id: 'p',
  kind: 'focus',
  startedAt: Date.now(),
  endedAt: Date.now(),
  plannedSeconds: 1500,
  actualSeconds: 1500,
  completed: true,
  ...over
});

describe('pomo', () => {
  it('formata o relógio', () => {
    expect(formatClock(1500)).toBe('25:00');
    expect(formatClock(59.2)).toBe('01:00');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(-3)).toBe('00:00');
  });

  it('formata durações', () => {
    expect(formatDuration(40)).toBe('40s');
    expect(formatDuration(1500)).toBe('25min');
    expect(formatDuration(6000)).toBe('1h40');
  });

  it('limita os minutos', () => {
    expect(clampMinutes(0)).toBe(1);
    expect(clampMinutes(500)).toBe(180);
    expect(clampMinutes(NaN)).toBe(1);
  });

  it('segue o ciclo clássico: 4 focos e pausa longa', () => {
    expect(getNextKind('focus', 1)).toEqual({ kind: 'short', cycleCount: 1 });
    expect(getNextKind('focus', 4)).toEqual({ kind: 'long', cycleCount: 4 });
    expect(getNextKind('short', 1)).toEqual({ kind: 'focus', cycleCount: 1 });
    expect(getNextKind('long', 4)).toEqual({ kind: 'focus', cycleCount: 0 });
  });

  it('resume o dia contando parciais no tempo focado', () => {
    const now = Date.now();
    const sessions = [
      make({ startedAt: now }),
      make({ startedAt: now, actualSeconds: 600, completed: false }),
      make({ kind: 'short', startedAt: now, actualSeconds: 300, plannedSeconds: 300 }),
      make({ startedAt: now - 3 * 86400000 })
    ];
    expect(summarizeDay(sessions, toDateKey(new Date(now)))).toEqual({
      focusSessions: 1,
      focusSeconds: 2100,
      interrupted: 1
    });
  });

  it('ordena da mais recente para a mais antiga', () => {
    const r = sortSessions([make({ id: 'a', startedAt: 1 }), make({ id: 'b', startedAt: 2 })]);
    expect(r.map((s) => s.id)).toEqual(['b', 'a']);
  });

  it('mescla sessões restauradas preservando novas e evitando duplicatas', () => {
    const older = make({ id: 'old', startedAt: 100 });
    const mid = make({ id: 'mid', startedAt: 200 });
    const newest = make({ id: 'new', startedAt: 300 });
    const currentDup = make({ id: 'mid', startedAt: 200, actualSeconds: 999 });
    const merged = mergeSessions([newest, currentDup], [older, mid]);
    expect(merged.map((s) => s.id)).toEqual(['new', 'mid', 'old']);
    expect(merged[1].actualSeconds).toBe(999);
  });

  it('divide listas em lotes de tamanho máximo (ex.: writeBatch do Firestore)', () => {
    expect(chunkItems([], 450)).toEqual([]);
    expect(chunkItems([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunkItems([1, 2, 3], 0)).toEqual([]);
  });

  it('remove campos undefined/vazios ao preparar sessão para o Firestore', () => {
    const raw: PomoSession = make({ id: 's1', habitId: undefined, taskId: '' });
    const clean = sanitizeSessionForCloud(raw);
    expect('habitId' in clean).toBe(false);
    expect('taskId' in clean).toBe(false);

    const linked = sanitizeSessionForCloud(make({ id: 's2', habitId: 'h1', taskId: 't1' }));
    expect(linked.habitId).toBe('h1');
    expect(linked.taskId).toBe('t1');
  });
});

describe('isDataReady', () => {
  const base = { authLoading: false, initialLoaded: true, cloudSync: false, uid: null, syncedUid: null };

  it('aguarda a autenticação e o carregamento inicial', () => {
    expect(isDataReady({ ...base, authLoading: true })).toBe(false);
    expect(isDataReady({ ...base, initialLoaded: false })).toBe(false);
  });

  it('sem nuvem, fica pronto assim que a autenticação termina', () => {
    expect(isDataReady(base)).toBe(true);
  });

  it('com conta conectada, só fica pronto depois da sincronização inicial dessa conta', () => {
    const cloud = { ...base, cloudSync: true, uid: 'u1' };
    expect(isDataReady({ ...cloud, syncedUid: null })).toBe(false);
    expect(isDataReady({ ...cloud, syncedUid: 'outra-conta' })).toBe(false);
    expect(isDataReady({ ...cloud, syncedUid: 'u1' })).toBe(true);
  });
});
