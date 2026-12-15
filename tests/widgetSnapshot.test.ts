import { describe, it, expect } from 'vitest';
import { buildWidgetSnapshot, WIDGET_HIDDEN_TITLE, WIDGET_SNAPSHOT_VERSION } from '@/lib/widgetSnapshot';
import type { Habit, PomoSession } from '@/types/habit';

function makeHabit(overrides: Partial<Habit> & Record<string, unknown> = {}): Habit {
  return {
    id: 'h1',
    title: 'Ler 20 páginas',
    category: 'Mente',
    icon: 'book',
    frequency: [0, 1, 2, 3, 4, 5, 6],
    createdAt: new Date(2026, 0, 1).getTime(),
    ...overrides
  } as Habit;
}

describe('buildWidgetSnapshot', () => {
  // Quarta-feira, 15 de julho de 2026 (getDay() === 3); amanhã é quinta (4)
  const wednesday = new Date(2026, 6, 15, 10, 30, 0);

  it('gera chaves de hoje e amanhã com versão e timestamp corretos', () => {
    const hTodayOnly = makeHabit({ id: 'h-wed', title: 'Só quarta', frequency: [3] });
    const hTomorrowOnly = makeHabit({ id: 'h-thu', title: 'Só quinta', frequency: [4] });
    const hBoth = makeHabit({ id: 'h-both', title: 'Diário', icon: 'dumbbell', frequency: [3, 4] });

    const snap = buildWidgetSnapshot({
      now: wednesday,
      habits: [hTodayOnly, hTomorrowOnly, hBoth],
      logs: { '2026-07-15': ['h-both'] },
      slips: {},
      discreet: false,
      lockEnabled: false
    });

    expect(snap.version).toBe(WIDGET_SNAPSHOT_VERSION);
    expect(snap.generatedAt).toBe(wednesday.getTime());
    expect(snap.private).toBe(false);
    expect(Object.keys(snap.days)).toEqual(['2026-07-15', '2026-07-16']);

    expect(snap.days['2026-07-15']).toEqual({
      done: 1,
      total: 2,
      items: [
        { id: 'h-wed', title: 'Só quarta', icon: 'book', done: false, hidden: false },
        { id: 'h-both', title: 'Diário', icon: 'dumbbell', done: true, hidden: false }
      ]
    });

    expect(snap.days['2026-07-16']).toEqual({
      done: 0,
      total: 2,
      items: [
        { id: 'h-thu', title: 'Só quinta', icon: 'book', done: false, hidden: false },
        { id: 'h-both', title: 'Diário', icon: 'dumbbell', done: false, hidden: false }
      ]
    });
  });

  it('lida com virada de mês e ano para o dia seguinte', () => {
    const dec31 = new Date(2026, 11, 31, 23, 50, 0);
    const snap = buildWidgetSnapshot({
      now: dec31,
      habits: [makeHabit()],
      logs: {},
      slips: {},
      discreet: false,
      lockEnabled: false
    });

    expect(Object.keys(snap.days)).toEqual(['2026-12-31', '2027-01-01']);
  });

  it('filtra hábitos arquivados, avoid, com meta do Pomo travando o check e com meta de quantidade', () => {
    const normal = makeHabit({ id: 'h-normal', title: 'Meditar', icon: 'brain' });
    const archived = makeHabit({ id: 'h-arch', title: 'Arquivado', archived: true });
    const avoid = makeHabit({ id: 'h-avoid', title: 'Sem açúcar', kind: 'avoid' });
    const pomoLocked = makeHabit({
      id: 'h-pomo-lock',
      title: 'Estudar',
      pomoGoal: { type: 'sessions', target: 2 }
    });
    const pomoMet = makeHabit({
      id: 'h-pomo-met',
      title: 'Foco concluído',
      pomoGoal: { type: 'sessions', target: 1 }
    });
    const quantity = makeHabit({
      id: 'h-qty',
      title: 'Beber água',
      amountGoal: { type: 'count', target: 8, unit: 'copos' }
    });

    const sessions: PomoSession[] = [
      {
        id: 'p1',
        kind: 'focus',
        startedAt: new Date(2026, 6, 15, 9, 0, 0).getTime(),
        endedAt: new Date(2026, 6, 15, 9, 25, 0).getTime(),
        plannedSeconds: 1500,
        actualSeconds: 1500,
        completed: true,
        habitId: 'h-pomo-met'
      }
    ];

    const snap = buildWidgetSnapshot({
      now: wednesday,
      habits: [normal, archived, avoid, pomoLocked, pomoMet, quantity],
      logs: {},
      slips: {},
      pomoSessions: sessions,
      discreet: false,
      lockEnabled: false
    });

    // Hoje: 5 hábitos ativos agendados (arquivado fora); avoid conta como feito (sem escorregão) => done: 1, total: 5
    expect(snap.days['2026-07-15'].total).toBe(5);
    expect(snap.days['2026-07-15'].done).toBe(1);
    // Na lista marcável do widget entram apenas normal e pomoMet (meta do Pomo já cumprida hoje)
    expect(snap.days['2026-07-15'].items.map((i) => i.id)).toEqual(['h-normal', 'h-pomo-met']);

    // Amanhã: sem sessões Pomo ainda, então pomoMet também fica travado; só h-normal entra na lista
    expect(snap.days['2026-07-16'].total).toBe(5);
    expect(snap.days['2026-07-16'].done).toBe(0);
    expect(snap.days['2026-07-16'].items.map((i) => i.id)).toEqual(['h-normal']);
  });

  it('reflete escorregões de hábitos a evitar na contagem de progresso do dia', () => {
    const avoid = makeHabit({ id: 'h-avoid', title: 'Sem redes', kind: 'avoid' });
    const build = makeHabit({ id: 'h-build', title: 'Correr' });

    const snap = buildWidgetSnapshot({
      now: wednesday,
      habits: [avoid, build],
      logs: { '2026-07-15': ['h-build'] },
      slips: { '2026-07-15': ['h-avoid'] },
      discreet: false,
      lockEnabled: false
    });

    // Escorregou no avoid => só h-build conta como feito (1/2), e lista tem apenas h-build
    expect(snap.days['2026-07-15'].done).toBe(1);
    expect(snap.days['2026-07-15'].total).toBe(2);
    expect(snap.days['2026-07-15'].items.map((i) => i.id)).toEqual(['h-build']);
  });

  it('esconde lista e títulos quando o bloqueio por PIN está ativo', () => {
    const secret = makeHabit({ id: 'h1', title: 'Segredo sensível' });

    const snap = buildWidgetSnapshot({
      now: wednesday,
      habits: [secret],
      logs: { '2026-07-15': ['h1'] },
      slips: {},
      discreet: false,
      lockEnabled: true
    });

    expect(snap.private).toBe(true);
    expect(snap.days['2026-07-15']).toEqual({ done: 1, total: 1, items: [] });
    expect(snap.days['2026-07-16']).toEqual({ done: 0, total: 1, items: [] });
    expect(JSON.stringify(snap)).not.toContain('Segredo sensível');
  });

  it('esconde lista e títulos quando o Modo Discreto global está ativo', () => {
    const secret = makeHabit({ id: 'h1', title: 'Terapia pessoal' });

    const snap = buildWidgetSnapshot({
      now: wednesday,
      habits: [secret],
      logs: {},
      slips: {},
      discreet: true,
      lockEnabled: false
    });

    expect(snap.private).toBe(true);
    expect(snap.days['2026-07-15']).toEqual({ done: 0, total: 1, items: [] });
    expect(JSON.stringify(snap)).not.toContain('Terapia pessoal');
  });

  it('substitui título de hábito com hideTitle por "Hábito discreto" preservando ícone', () => {
    const hiddenHabit = makeHabit({
      id: 'h-secret',
      title: 'Diário íntimo',
      icon: 'pen',
      hideTitle: true
    });
    const visibleHabit = makeHabit({
      id: 'h-vis',
      title: 'Caminhar',
      icon: 'activity'
    });

    const snap = buildWidgetSnapshot({
      now: wednesday,
      habits: [hiddenHabit, visibleHabit],
      logs: {},
      slips: {},
      discreet: false,
      lockEnabled: false
    });

    expect(snap.private).toBe(false);
    expect(snap.days['2026-07-15'].items).toEqual([
      { id: 'h-secret', title: WIDGET_HIDDEN_TITLE, icon: 'pen', done: false, hidden: true },
      { id: 'h-vis', title: 'Caminhar', icon: 'activity', done: false, hidden: false }
    ]);
    expect(JSON.stringify(snap)).not.toContain('Diário íntimo');
  });

  it('inclui horário de lembrete quando reminderTime válido está presente (compatível com spec 01)', () => {
    const withTime = makeHabit({ id: 'h-time', title: 'Treino', reminderTime: '18:00' });
    const withInvalidTime = makeHabit({ id: 'h-bad', title: 'Leitura', reminderTime: '25:99' });

    const snap = buildWidgetSnapshot({
      now: wednesday,
      habits: [withTime, withInvalidTime],
      logs: {},
      slips: {},
      discreet: false,
      lockEnabled: false
    });

    expect(snap.days['2026-07-15'].items).toEqual([
      { id: 'h-time', title: 'Treino', icon: 'book', done: false, hidden: false, time: '18:00' },
      { id: 'h-bad', title: 'Leitura', icon: 'book', done: false, hidden: false }
    ]);
  });

  it('coloca hábitos em destaque primeiro e trata hábitos semanais na virada de semana', () => {
    // Domingo 19/07/2026; amanhã é segunda 20/07/2026 (nova semana)
    const sunday = new Date(2026, 6, 19, 14, 0, 0);
    const weeklyDone = makeHabit({
      id: 'h-weekly',
      title: 'Academia 2x',
      weeklyTarget: 2,
      weeklyTargetFrom: '2026-07-13'
    });
    const featured = makeHabit({ id: 'h-feat', title: 'Prioridade', featured: true });
    const regular = makeHabit({ id: 'h-reg', title: 'Normal' });

    const snap = buildWidgetSnapshot({
      now: sunday,
      habits: [regular, weeklyDone, featured],
      // Meta semanal já batida na semana 2026-07-13 (segunda e quarta)
      logs: {
        '2026-07-13': ['h-weekly'],
        '2026-07-15': ['h-weekly']
      },
      slips: {},
      discreet: false,
      lockEnabled: false
    });

    // Domingo: weeklyDone já bateu a meta da semana e não foi feito hoje -> não entra como devido
    expect(snap.days['2026-07-19'].items.map((i) => i.id)).toEqual(['h-feat', 'h-reg']);
    // Segunda (nova semana): weeklyDone volta a ser devido; featured continua primeiro
    expect(snap.days['2026-07-20'].items.map((i) => i.id)).toEqual(['h-feat', 'h-reg', 'h-weekly']);
  });
});
