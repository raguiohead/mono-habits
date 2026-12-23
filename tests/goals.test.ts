import { describe, expect, it, vi } from 'vitest';
import { type Goal } from '@/types/goal';
import { type Habit, type LogsMap, type ProgressMap, type SlipsMap } from '@/types/habit';
import { clearLocalUserData } from '@/lib/storage';
import {
  computeGoalProgress,
  detachHabitFromGoals,
  formatGoalDeadline,
  formatGoalValue,
  getGoalDateShortcuts,
  mergeGoals,
  normalizeGoal,
  reconcileGoalsSnapshot,
  toFirestoreGoal
} from '@/lib/goals';

const makeHabit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'h-read',
  title: 'Leitura',
  category: 'Intelecto',
  icon: 'book',
  frequency: [0, 1, 2, 3, 4, 5, 6],
  createdAt: new Date(2026, 0, 1).getTime(),
  ...overrides
});

const makeGoal = (overrides: Partial<Goal> = {}): Goal => ({
  id: 'g-1',
  title: '12 livros no ano',
  kind: 'manual',
  target: 12,
  unit: 'livros',
  current: 0,
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  createdAt: 1000,
  updatedAt: 1000,
  ...overrides
});

describe('normalizeGoal e toFirestoreGoal', () => {
  it('valida cada tipo e rejeita dados inválidos', () => {
    expect(normalizeGoal(null)).toBeNull();
    expect(normalizeGoal({ ...makeGoal(), title: '   ' })).toBeNull();
    expect(normalizeGoal({ ...makeGoal(), startDate: '2026-12-31', endDate: '2026-01-01' })).toBeNull();
    expect(normalizeGoal({ ...makeGoal(), kind: 'manual', target: undefined })).toBeNull();
    expect(normalizeGoal({ ...makeGoal(), kind: 'unknown' })).toBeNull();

    const intention = normalizeGoal({
      id: 'g-int',
      title: 'Preferir alimentos in natura',
      kind: 'intention',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      createdAt: 10,
      updatedAt: 20
    });
    expect(intention).not.toBeNull();
    expect(intention?.target).toBeUndefined();

    const manual = normalizeGoal(makeGoal({ current: 5, unit: '  livros muito longo mesmo  ' }));
    expect(manual?.unit?.length).toBeLessThanOrEqual(12);
    expect(toFirestoreGoal(manual!)).not.toHaveProperty('cadence');
  });
});

describe('computeGoalProgress', () => {
  const today = new Date(2026, 5, 10); // quarta, 10/06/2026

  it('manual: calcula percentual limitado a 100 mostrando valor real e ritmo gentil', () => {
    const goal = makeGoal({ current: 5, target: 12 });
    const res = computeGoalProgress(goal, [], {}, {}, {}, today);
    expect(res.current).toBe(5);
    expect(res.percent).toBe(42);
    expect(res.reached).toBe(false);
    expect(res.group).toBe('active');
    expect(res.pace).toBe('on-track'); // ~44% do ano, floor(0.44 * 12) = 5

    const behind = computeGoalProgress(makeGoal({ current: 4, target: 12 }), [], {}, {}, {}, today);
    expect(behind.pace).toBe('behind');

    const over = computeGoalProgress(makeGoal({ current: 15, target: 12 }), [], {}, {}, {}, today);
    expect(over.current).toBe(15);
    expect(over.percent).toBe(100);
    expect(over.reached).toBe(true);
    expect(over.group).toBe('done');
    expect(over.pace).toBeNull();
  });

  it('habit-days (total): ignora datas futuras e dias fora do período', () => {
    const habit = makeHabit({ id: 'h-ex' });
    const logs: LogsMap = {
      '2025-12-31': ['h-ex'], // antes de startDate
      '2026-06-08': ['h-ex'], // dentro
      '2026-06-09': ['h-ex'], // dentro
      '2026-06-10': ['h-ex'], // hoje
      '2026-06-11': ['h-ex'] // futuro — não conta!
    };
    const goal = makeGoal({
      kind: 'habit-days',
      habitId: 'h-ex',
      cadence: 'total',
      target: 10
    });
    const res = computeGoalProgress(goal, [habit], logs, {}, {}, today);
    expect(res.current).toBe(3);
  });

  it('habit-days (week): conta semana atual (seg-dom) e semanas cumpridas', () => {
    const habit = makeHabit({ id: 'h-ex' });
    // Semana 01/06 a 07/06: 2 dias (cumprida)
    // Semana 08/06 a 14/06 (atual, hoje é 10/06): 1 dia (+ 1 futuro ignorado)
    const logs: LogsMap = {
      '2026-06-01': ['h-ex'],
      '2026-06-03': ['h-ex'],
      '2026-06-09': ['h-ex'],
      '2026-06-12': ['h-ex'] // futuro
    };
    const goal = makeGoal({
      kind: 'habit-days',
      habitId: 'h-ex',
      cadence: 'week',
      target: 2,
      startDate: '2026-06-01',
      endDate: '2026-06-30'
    });
    const res = computeGoalProgress(goal, [habit], logs, {}, {}, today);
    expect(res.currentWeekKey).toBe('2026-06-08');
    expect(res.current).toBe(1);
    expect(res.reached).toBe(false);
    expect(res.weeksMet).toBe(1);
    expect(res.weeksTotal).toBe(2);
    expect(res.pace).toBeNull(); // ritmo só para total
  });

  it('habit-amount (week): soma progresso diário dentro da semana e respeita privacidade na formatação', () => {
    const habit = makeHabit({
      id: 'h-ex',
      amountGoal: { type: 'minutes', target: 30 }
    });
    const progress: ProgressMap = {
      '2026-06-08': { 'h-ex': 45 },
      '2026-06-09': { 'h-ex': 45 },
      '2026-06-11': { 'h-ex': 60 } // futuro
    };
    const goal = makeGoal({
      kind: 'habit-amount',
      habitId: 'h-ex',
      cadence: 'week',
      target: 150,
      startDate: '2026-06-01',
      endDate: '2026-12-31'
    });
    const res = computeGoalProgress(goal, [habit], {}, progress, {}, today);
    expect(res.current).toBe(90);
    expect(res.percent).toBe(60);
    expect(formatGoalValue(goal, res, habit, false)).toBe('90 de 150 min esta semana');
    expect(formatGoalValue(goal, res, habit, true)).toBe('90 de 150 esta semana');
  });

  it('hábito a evitar: habit-days conta dias limpos dentro do período', () => {
    const avoidHabit = makeHabit({
      id: 'h-avoid',
      kind: 'avoid',
      createdAt: new Date(2026, 5, 1).getTime()
    });
    const slips: SlipsMap = {
      '2026-06-03': ['h-avoid'],
      '2026-06-07': ['h-avoid']
    };
    const goal = makeGoal({
      kind: 'habit-days',
      habitId: 'h-avoid',
      cadence: 'total',
      target: 30,
      startDate: '2026-06-01',
      endDate: '2026-06-30'
    });
    // De 01/06 a 10/06 = 10 dias, menos 2 escorregões = 8 dias limpos
    const res = computeGoalProgress(goal, [avoidHabit], {}, {}, slips, today);
    expect(res.current).toBe(8);
    expect(formatGoalValue(goal, res, avoidHabit, false)).toBe('8 de 30 dias limpos');
  });

  it('hábito arquivado mantém vínculo; hábito excluído marca habitMissing sem apagar meta', () => {
    const archived = makeHabit({ id: 'h-arch', archived: true });
    const goal = makeGoal({
      kind: 'habit-days',
      habitId: 'h-arch',
      cadence: 'total',
      target: 5
    });
    const withArchived = computeGoalProgress(goal, [archived], { '2026-06-08': ['h-arch'] }, {}, {}, today);
    expect(withArchived.habitMissing).toBe(false);
    expect(withArchived.current).toBe(1);

    const { next, changed } = detachHabitFromGoals([goal], 'h-arch', 9999);
    expect(changed).toHaveLength(1);
    expect(next[0].habitId).toBeUndefined();
    expect(next[0].title).toBe(goal.title);
    expect(next[0].endDate).toBe(goal.endDate);
    expect(next[0].updatedAt).toBe(9999);

    const afterDelete = computeGoalProgress(next[0], [], {}, {}, {}, today);
    expect(afterDelete.habitMissing).toBe(true);
    expect(afterDelete.current).toBe(0);
  });

  it('intention e encerramento de período', () => {
    const intention = makeGoal({
      kind: 'intention',
      target: undefined,
      unit: undefined,
      current: undefined,
      endDate: '2026-05-01'
    });
    const endedRes = computeGoalProgress(intention, [], {}, {}, {}, today);
    expect(endedRes.group).toBe('ended');
    expect(endedRes.remainingDays).toBe(0);

    const doneRes = computeGoalProgress({ ...intention, doneAt: 500 }, [], {}, {}, {}, today);
    expect(doneRes.group).toBe('done');
    expect(doneRes.reached).toBe(true);
  });
});

describe('mergeGoals (login/sync LWW sem duplicar nem perder)', () => {
  it('mantém metas exclusivas de cada lado e resolve conflito pelo updatedAt mais recente', () => {
    const local = [
      makeGoal({ id: 'g-local', title: 'Só local', updatedAt: 100 }),
      makeGoal({ id: 'g-shared', title: 'Versão local', updatedAt: 300 })
    ];
    const remote = [
      makeGoal({ id: 'g-remote', title: 'Só nuvem', updatedAt: 150 }),
      makeGoal({ id: 'g-shared', title: 'Versão nuvem', updatedAt: 200 })
    ];

    const merged = mergeGoals(local, remote);
    expect(merged).toHaveLength(3);
    expect(merged.find((g) => g.id === 'g-local')?.title).toBe('Só local');
    expect(merged.find((g) => g.id === 'g-remote')?.title).toBe('Só nuvem');
    expect(merged.find((g) => g.id === 'g-shared')?.title).toBe('Versão local');

    const withRemoval = mergeGoals(local, [], new Set(['g-local']));
    expect(withRemoval.some((g) => g.id === 'g-local')).toBe(false);
  });
});

describe('atalhos e texto de prazo', () => {
  it('gera Este ano, Próximo ano e Este trimestre', () => {
    const shortcuts = getGoalDateShortcuts(new Date(2026, 5, 10));
    expect(shortcuts).toEqual([
      { id: 'this-year', label: 'Este ano', startDate: '2026-01-01', endDate: '2026-12-31' },
      { id: 'next-year', label: 'Próximo ano', startDate: '2027-01-01', endDate: '2027-12-31' },
      { id: 'this-quarter', label: 'Este trimestre', startDate: '2026-04-01', endDate: '2026-06-30' }
    ]);
    expect(formatGoalDeadline(makeGoal({ startDate: '2026-06-01', endDate: '2026-06-10' }), new Date(2026, 5, 10))).toBe('Encerra hoje');
  });
});

describe('reconcileGoalsSnapshot (decisão pura de sync)', () => {
  it('primeira entrada com metas locais: mescla local -> nuvem e só marca migrado fora do cache', () => {
    const local = [makeGoal({ id: 'g-loc', updatedAt: 100 })];
    const remote = [makeGoal({ id: 'g-rem', updatedAt: 200 })];

    const fromServer = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: null,
      hasMigrated: false,
      fromCache: false,
      localGoals: local,
      remoteGoals: remote,
      pending: { upserts: {}, deletes: {} },
      isInitialSnapshot: true
    });
    expect(fromServer.discardLocal).toBe(false);
    expect(fromServer.nextLocal).toHaveLength(2);
    expect(fromServer.toUpload.map((g) => g.id)).toEqual(['g-loc']);
    expect(fromServer.markMigrated).toBe(true);
    expect(fromServer.nextPending.upserts['g-loc']).toBe(100);
  });

  it('snapshot do cache vazio: não apaga metas locais nem marca migração', () => {
    const local = [makeGoal({ id: 'g-loc', updatedAt: 100 })];
    const res = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: false,
      fromCache: true,
      localGoals: local,
      remoteGoals: [],
      pending: { upserts: {}, deletes: {} },
      isInitialSnapshot: true
    });
    expect(res.ignoredEmptyCache).toBe(true);
    expect(res.nextLocal).toEqual(local);
    expect(res.toUpload).toEqual([]);
    expect(res.markMigrated).toBe(false);
  });

  it('meta excluída em outro aparelho: após migração, NÃO ressuscita', () => {
    const local = [
      makeGoal({ id: 'g-keep', updatedAt: 100 }),
      makeGoal({ id: 'g-deleted-elsewhere', updatedAt: 100 })
    ];
    const remote = [makeGoal({ id: 'g-keep', updatedAt: 100 })];

    const res = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      localGoals: local,
      remoteGoals: remote,
      removedRemoteIds: new Set(['g-deleted-elsewhere']),
      pending: { upserts: {}, deletes: {} },
      isInitialSnapshot: true
    });
    expect(res.nextLocal.map((g) => g.id)).toEqual(['g-keep']);
    expect(res.toUpload).toEqual([]);
  });

  it('meta criada ou editada sem internet: pending.upserts preserva e agenda reenvio', () => {
    const local = [makeGoal({ id: 'g-offline', updatedAt: 500 })];
    const res = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      localGoals: local,
      remoteGoals: [],
      pending: { upserts: { 'g-offline': 500 }, deletes: {} },
      isInitialSnapshot: false
    });
    expect(res.nextLocal.map((g) => g.id)).toEqual(['g-offline']);
    expect(res.toUpload.map((g) => g.id)).toEqual(['g-offline']);
    expect(res.nextPending.upserts['g-offline']).toBe(500);
  });

  it('exclusão pendente sem internet: mantém removida e reenvia delete', () => {
    const remote = [makeGoal({ id: 'g-del', updatedAt: 100 })];
    const res = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      localGoals: [],
      remoteGoals: remote,
      pending: { upserts: {}, deletes: { 'g-del': 300 } },
      isInitialSnapshot: false
    });
    expect(res.nextLocal).toEqual([]);
    expect(res.toDelete).toEqual(['g-del']);
    expect(res.nextPending.deletes['g-del']).toBe(300);
  });

  it('edição concorrente: servidor mais recente vence e limpa pendência', () => {
    const local = [makeGoal({ id: 'g-1', title: 'Local', updatedAt: 200 })];
    const remote = [makeGoal({ id: 'g-1', title: 'Remoto novo', updatedAt: 400 })];
    const res = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      localGoals: local,
      remoteGoals: remote,
      pending: { upserts: { 'g-1': 200 }, deletes: {} },
      isInitialSnapshot: false
    });
    expect(res.nextLocal[0].title).toBe('Remoto novo');
    expect(res.toUpload).toEqual([]);
    expect(res.nextPending.upserts['g-1']).toBeUndefined();
  });

  it('conta diferente: descarta metas locais e não envia para a nova conta', () => {
    const local = [makeGoal({ id: 'g-old-user', updatedAt: 999 })];
    const remote = [makeGoal({ id: 'g-new-user', updatedAt: 100 })];
    const res = reconcileGoalsSnapshot({
      uid: 'u2',
      lastSyncedUid: 'u1',
      hasMigrated: false,
      fromCache: false,
      localGoals: local,
      remoteGoals: remote,
      pending: { upserts: { 'g-old-user': 999 }, deletes: {} },
      isInitialSnapshot: true
    });
    expect(res.discardLocal).toBe(true);
    expect(res.nextLocal.map((g) => g.id)).toEqual(['g-new-user']);
    expect(res.toUpload).toEqual([]);
    expect(res.nextPending).toEqual({ upserts: {}, deletes: {} });
  });

  it('meta semanal encerrada mostra semanas cumpridas em vez de "esta semana"', () => {
    const habit = makeHabit({ id: 'h-ex', amountGoal: { type: 'minutes', target: 30 } });
    const goal = makeGoal({
      kind: 'habit-amount',
      habitId: 'h-ex',
      cadence: 'week',
      target: 150,
      startDate: '2026-05-01',
      endDate: '2026-05-31'
    });
    const res = computeGoalProgress(goal, [habit], {}, {}, {}, new Date(2026, 5, 10));
    expect(res.group).toBe('ended');
    expect(formatGoalValue(goal, res, habit, false)).toContain('semanas cumpridas');
    expect(formatGoalValue(goal, res, habit, false)).not.toContain('esta semana');
  });

  it('meta manual com doneAt antigo reabre se alvo aumenta acima do progresso', () => {
    const goal = makeGoal({
      kind: 'manual',
      current: 12,
      target: 24,
      doneAt: undefined
    });
    const res = computeGoalProgress(goal, [], {}, {}, {}, new Date(2026, 5, 10));
    expect(res.reached).toBe(false);
    expect(res.group).toBe('active');
    expect(res.percent).toBe(50);
  });

  it('clearLocalUserData remove mono_habits_goals_v1 e mono_habits_goals_pending_v1', () => {
    const store = new Map<string, string>([
      ['mono_habits_goals_v1', '[{"id":"g-1"}]'],
      ['mono_habits_goals_pending_v1', '{"upserts":{"g-1":1},"deletes":{}}'],
      ['mono_goals_migrated_u1', '1']
    ]);
    const mockStorage = {
      get length() {
        return store.size;
      },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear()
    };
    vi.stubGlobal('localStorage', mockStorage);
    try {
      clearLocalUserData();
      expect(store.has('mono_habits_goals_v1')).toBe(false);
      expect(store.has('mono_habits_goals_pending_v1')).toBe(false);
      expect(store.has('mono_goals_migrated_u1')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('eco local (hasPendingWrites) nunca confirma upsert/delete nem marca migração', () => {
    const g = makeGoal({ id: 'g-echo', updatedAt: 500 });
    const upsertEcho = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      hasPendingWrites: true,
      remotePendingWriteIds: new Set(['g-echo']),
      localGoals: [g],
      remoteGoals: [g],
      pending: { upserts: { 'g-echo': 500 }, deletes: {} },
      isInitialSnapshot: false
    });
    expect(upsertEcho.nextPending.upserts['g-echo']).toBe(500);
    expect(upsertEcho.markMigrated).toBe(false);

    const deleteEcho = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      hasPendingWrites: true,
      localGoals: [],
      remoteGoals: [],
      pending: { upserts: {}, deletes: { 'g-echo': 600 } },
      isInitialSnapshot: false
    });
    expect(deleteEcho.nextPending.deletes['g-echo']).toBe(600);
  });

  it('sequência completa: gravar -> eco local -> recusa -> snapshot sem a gravação mantém local e pendente sem laço', () => {
    const localGoal = makeGoal({ id: 'g-rej', title: 'Local v1', updatedAt: 500 });
    // 1. Eco local (hasPendingWrites: true) após setDoc: pendência NÃO é apagada
    const afterEcho = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      hasPendingWrites: true,
      remotePendingWriteIds: new Set(['g-rej']),
      attemptedUpserts: { 'g-rej': 500 },
      localGoals: [localGoal],
      remoteGoals: [localGoal],
      pending: { upserts: { 'g-rej': 500 }, deletes: {} },
      isInitialSnapshot: false
    });
    expect(afterEcho.nextPending.upserts['g-rej']).toBe(500);
    expect(afterEcho.toUpload).toEqual([]); // já tentado nesta sessão

    // 2. Servidor recusa e vem snapshot confirmado SEM a gravação
    const afterReject = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      hasPendingWrites: false,
      attemptedUpserts: { 'g-rej': 500 },
      localGoals: afterEcho.nextLocal,
      remoteGoals: [],
      pending: afterEcho.nextPending,
      isInitialSnapshot: false
    });
    expect(afterReject.nextLocal.map((g) => g.id)).toEqual(['g-rej']); // segue local!
    expect(afterReject.nextPending.upserts['g-rej']).toBe(500); // segue pendente!
    expect(afterReject.toUpload).toEqual([]); // NÃO entra em laço de reenvio na mesma sessão!

    // 3. Nova edição (updatedAt mais novo) libera nova tentativa
    const edited = { ...localGoal, title: 'Local v2', updatedAt: 900 };
    const afterNewEdit = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      attemptedUpserts: { 'g-rej': 500 },
      localGoals: [edited],
      remoteGoals: [],
      pending: { upserts: { 'g-rej': 900 }, deletes: {} },
      isInitialSnapshot: false
    });
    expect(afterNewEdit.toUpload.map((g) => g.updatedAt)).toEqual([900]);
  });

  it('exclusão pendente não entra em laço quando já tentada na sessão', () => {
    const remote = makeGoal({ id: 'g-del-loop', updatedAt: 100 });
    const res = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: 'u1',
      hasMigrated: true,
      fromCache: false,
      attemptedDeletes: { 'g-del-loop': 300 },
      localGoals: [],
      remoteGoals: [remote],
      pending: { upserts: {}, deletes: { 'g-del-loop': 300 } },
      isInitialSnapshot: false
    });
    expect(res.toDelete).toEqual([]); // não reenvia delete já tentado nesta sessão
    expect(res.nextPending.deletes['g-del-loop']).toBe(300);
  });

  it('primeira entrada com cache não vazio: sempre registra pendência para toUpload', () => {
    const localOnly = makeGoal({ id: 'g-local', updatedAt: 200 });
    const remoteCached = makeGoal({ id: 'g-cached', updatedAt: 100 });
    const res = reconcileGoalsSnapshot({
      uid: 'u1',
      lastSyncedUid: null,
      hasMigrated: false,
      fromCache: true,
      localGoals: [localOnly],
      remoteGoals: [remoteCached],
      pending: { upserts: {}, deletes: {} },
      isInitialSnapshot: true
    });
    expect(res.toUpload.map((g) => g.id)).toEqual(['g-local']);
    expect(res.nextPending.upserts['g-local']).toBe(200);
    expect(res.markMigrated).toBe(false);
  });
});
