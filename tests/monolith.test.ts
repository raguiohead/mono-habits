import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { Monolith } from '@/components/Monolith';
import {
  CLARITY_OPACITY,
  MAX_MONOLITH_LEVEL,
  MONOLITH_THRESHOLDS,
  clarityForRate,
  countHabitCompletions,
  countTotalCompletions,
  detectMonolithLevelUp,
  levelForTotal,
  monolithAriaLabel,
  monolithClaritySummary,
  monolithState,
  sanitizeMonolithSeen
} from '@/lib/monolith';
import { addDays, toDateKey } from '@/lib/dateUtils';
import type { Habit, LogsMap, SlipsMap } from '@/types/habit';

const NOW = new Date(2025, 5, 30, 12); // 2025-06-30 (segunda-feira)
const daysAgo = (n: number) => addDays(NOW, -n);

const makeHabit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'h1',
  title: 'Ler',
  category: 'Intelecto',
  icon: 'book',
  frequency: [0, 1, 2, 3, 4, 5, 6],
  archived: false,
  createdAt: new Date(2025, 0, 1).getTime(),
  ...overrides
});

const logsFromOffsets = (habitId: string, offsets: number[]): LogsMap => {
  const logs: LogsMap = {};
  for (const o of offsets) {
    const k = toDateKey(daysAgo(o));
    logs[k] = [...(logs[k] || []), habitId];
  }
  return logs;
};

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('limiares do Monólito', () => {
  it('mapeia exatamente os 13 limiares (níveis 0 a 12)', () => {
    expect(MONOLITH_THRESHOLDS).toEqual([0, 5, 15, 30, 50, 80, 120, 170, 230, 300, 400, 520, 666]);
    expect(MAX_MONOLITH_LEVEL).toBe(12);

    expect(levelForTotal(-5)).toBe(0);
    expect(levelForTotal(0)).toBe(0);
    expect(levelForTotal(4)).toBe(0);
    expect(levelForTotal(5)).toBe(1);
    expect(levelForTotal(14)).toBe(1);
    expect(levelForTotal(15)).toBe(2);
    expect(levelForTotal(29)).toBe(2);
    expect(levelForTotal(30)).toBe(3);
    expect(levelForTotal(50)).toBe(4);
    expect(levelForTotal(80)).toBe(5);
    expect(levelForTotal(120)).toBe(6);
    expect(levelForTotal(170)).toBe(7);
    expect(levelForTotal(230)).toBe(8);
    expect(levelForTotal(300)).toBe(9);
    expect(levelForTotal(400)).toBe(10);
    expect(levelForTotal(520)).toBe(11);
    expect(levelForTotal(665)).toBe(11);
    expect(levelForTotal(666)).toBe(12);
    expect(levelForTotal(999)).toBe(12);
  });

  it('retorna layers igual ao level e nextAt correto (null no nível 12)', () => {
    const h = makeHabit();
    const s0 = monolithState({ habits: [h], logs: {}, today: NOW });
    expect(s0).toMatchObject({ level: 0, layers: 0, nextAt: 5, remaining: 5 });

    // 156 check-ins → nível 6 (limiar 120), próxima camada em 170 (faltam 14)
    const s6 = monolithState({ habits: [h], logs: logsFromOffsets('h1', range(0, 155)), today: NOW });
    expect(s6).toMatchObject({ level: 6, layers: 6, nextAt: 170, remaining: 14 });

    // 666 check-ins → nível 12 (máximo), nextAt null
    const logs666: LogsMap = {};
    for (let i = 0; i < 222; i++) {
      logs666[toDateKey(daysAgo(i))] = ['h1', 'h2', 'h3'];
    }
    const s12 = monolithState({
      habits: [h, makeHabit({ id: 'h2' }), makeHabit({ id: 'h3' })],
      logs: logs666,
      today: NOW
    });
    expect(s12).toMatchObject({ level: 12, layers: 12, nextAt: null, remaining: 0 });
  });
});

describe('contagem acumulada e nível nunca cai', () => {
  it('inclui dias limpos de hábitos a evitar e desconta escorregões', () => {
    // Criado há 9 dias (10 dias corridos até hoje inclusive) com 2 escorregões = 8 dias limpos
    const avoidHabit = makeHabit({ id: 'av1', kind: 'avoid', createdAt: daysAgo(9).getTime() });
    const slips: SlipsMap = {
      [toDateKey(daysAgo(4))]: ['av1'],
      [toDateKey(daysAgo(1))]: ['av1']
    };
    const total = countTotalCompletions([avoidHabit], {}, slips, NOW);
    expect(total).toBe(8);

    const state = monolithState({ habits: [avoidHabit], logs: {}, slips, today: NOW });
    expect(state.level).toBe(1); // 8 >= 5
    expect(state.nextAt).toBe(15);
  });

  it('ignora registros futuros e entradas duplicadas no mesmo dia', () => {
    const h = makeHabit();
    const logs: LogsMap = {
      [toDateKey(daysAgo(1))]: ['h1', 'h1'],
      [toDateKey(NOW)]: ['h1'],
      [toDateKey(addDays(NOW, 1))]: ['h1']
    };
    expect(countTotalCompletions([h], logs, {}, NOW)).toBe(2);
  });

  it('uma semana inteira sem check-ins nunca remove camadas, apenas reduz a nitidez', () => {
    const h = makeHabit();
    // 35 check-ins feitos há mais de 2 semanas (nível 3), 0 nos últimos 7 dias
    const logs = logsFromOffsets('h1', range(14, 48));
    const state = monolithState({ habits: [h], logs, today: NOW });
    expect(state.level).toBe(3);
    expect(state.layers).toBe(3);
    expect(state.clarity).toBe(0);
  });

  it('preserva o nível mesmo após arquivar um hábito ou quando seenLevel é maior', () => {
    const archived = makeHabit({ archived: true });
    const logs = logsFromOffsets('h1', range(10, 24)); // 15 check-ins
    const afterArchive = monolithState({ habits: [archived], logs, today: NOW });
    expect(afterArchive.level).toBe(2);

    const withSeenFloor = monolithState({ habits: [makeHabit()], logs: {}, today: NOW, seenLevel: 4 });
    expect(withSeenFloor.level).toBe(4);
    expect(withSeenFloor.layers).toBe(4);
    expect(withSeenFloor.nextAt).toBe(80);
  });
});

describe('contagem por hábito (countHabitCompletions)', () => {
  it('conta apenas o hábito informado quando há logs de vários hábitos', () => {
    const h1 = makeHabit({ id: 'h1' });
    const h2 = makeHabit({ id: 'h2', title: 'Correr' });
    const logs: LogsMap = {
      [toDateKey(daysAgo(2))]: ['h1', 'h2', 'deleted-habit'],
      [toDateKey(daysAgo(1))]: ['h1', 'deleted-habit'],
      [toDateKey(NOW)]: ['h1', 'h1']
    };

    expect(countHabitCompletions(h1, logs, {}, NOW)).toBe(3);
    expect(countHabitCompletions(h2, logs, {}, NOW)).toBe(1);
    expect(countHabitCompletions(makeHabit({ id: 'h3' }), logs, {}, NOW)).toBe(0);
    // Total do Monólito continua somando todos os ids únicos presentes em logs (incluindo excluídos)
    expect(countTotalCompletions([h1, h2], logs, {}, NOW)).toBe(6);
  });

  it('ignora ids duplicados no mesmo dia e datas futuras', () => {
    const h1 = makeHabit({ id: 'h1' });
    const logs: LogsMap = {
      [toDateKey(daysAgo(1))]: ['h1', 'h1', 'other'],
      [toDateKey(NOW)]: ['h1', 'h1'],
      [toDateKey(addDays(NOW, 1))]: ['h1'],
      [toDateKey(addDays(NOW, 7))]: ['h1']
    };

    expect(countHabitCompletions(h1, logs, {}, NOW)).toBe(2);
  });

  it('conta dias limpos de hábito a evitar com e sem escorregões, ignorando logs de outros hábitos', () => {
    // 5 dias corridos (4 dias atrás até hoje inclusive)
    const avoidClean = makeHabit({ id: 'av-clean', kind: 'avoid', createdAt: daysAgo(4).getTime() });
    const avoidWithSlips = makeHabit({ id: 'av-slip', kind: 'avoid', createdAt: daysAgo(4).getTime() });
    const logs: LogsMap = {
      [toDateKey(daysAgo(2))]: ['other-1', 'other-2', 'av-clean'],
      [toDateKey(daysAgo(1))]: ['other-1', 'av-slip']
    };
    const slips: SlipsMap = {
      [toDateKey(daysAgo(3))]: ['av-slip'],
      [toDateKey(NOW)]: ['av-slip']
    };

    expect(countHabitCompletions(avoidClean, logs, slips, NOW)).toBe(5);
    expect(countHabitCompletions(avoidWithSlips, logs, slips, NOW)).toBe(3);
  });

  it('conta corretamente hábitos arquivados (a construir e a evitar)', () => {
    const archivedBuild = makeHabit({ id: 'arch-b', archived: true });
    const archivedAvoid = makeHabit({
      id: 'arch-av',
      kind: 'avoid',
      archived: true,
      createdAt: daysAgo(3).getTime()
    });
    const logs: LogsMap = {
      [toDateKey(daysAgo(2))]: ['arch-b', 'other'],
      [toDateKey(NOW)]: ['arch-b']
    };
    const slips: SlipsMap = {
      [toDateKey(daysAgo(1))]: ['arch-av']
    };

    expect(countHabitCompletions(archivedBuild, logs, slips, NOW)).toBe(2);
    expect(countHabitCompletions(archivedAvoid, logs, slips, NOW)).toBe(3);
    // No Monólito, hábito a evitar arquivado continua não somando dias limpos
    expect(countTotalCompletions([archivedBuild, archivedAvoid], logs, slips, NOW)).toBe(3);
  });
});

describe('clarity por faixa dos últimos 7 dias', () => {
  it('classifica exatamente nos cortes <25%, <50%, <80% e >=80%', () => {
    expect(clarityForRate(0)).toBe(0);
    expect(clarityForRate(24)).toBe(0);
    expect(clarityForRate(25)).toBe(1);
    expect(clarityForRate(49)).toBe(1);
    expect(clarityForRate(50)).toBe(2);
    expect(clarityForRate(79)).toBe(2);
    expect(clarityForRate(80)).toBe(3);
    expect(clarityForRate(100)).toBe(3);
  });

  it('calcula clarity e dias ativos na última semana via analytics', () => {
    const h = makeHabit();
    // 1 de 7 dias = 14% → clarity 0
    expect(monolithState({ habits: [h], logs: logsFromOffsets('h1', [0]), today: NOW })).toMatchObject({
      clarity: 0,
      activeDaysLastWeek: 1
    });
    // 2 de 7 dias = 29% → clarity 1
    expect(monolithState({ habits: [h], logs: logsFromOffsets('h1', [0, 1]), today: NOW })).toMatchObject({
      clarity: 1,
      activeDaysLastWeek: 2
    });
    // 4 de 7 dias = 57% → clarity 2
    expect(monolithState({ habits: [h], logs: logsFromOffsets('h1', [0, 1, 2, 3]), today: NOW })).toMatchObject({
      clarity: 2,
      activeDaysLastWeek: 4
    });
    // 6 de 7 dias = 86% → clarity 3
    expect(monolithState({ habits: [h], logs: logsFromOffsets('h1', [0, 1, 2, 3, 4, 5]), today: NOW })).toMatchObject({
      clarity: 3,
      activeDaysLastWeek: 6
    });
  });
});

describe('detecção de subida de nível e sanitização', () => {
  it('semeia em silêncio na primeira execução e dispara apenas ao subir', () => {
    expect(detectMonolithLevelUp(3, null)).toEqual({ leveledUp: false, nextSeen: 3 });
    expect(detectMonolithLevelUp(3, 3)).toEqual({ leveledUp: false, nextSeen: 3 });
    expect(detectMonolithLevelUp(4, 3)).toEqual({ leveledUp: true, nextSeen: 4 });
    // Pular vários níveis de uma vez dispara uma vez com o maior nível
    expect(detectMonolithLevelUp(7, 4)).toEqual({ leveledUp: true, nextSeen: 7 });
    // Nunca reduz o nível visto
    expect(detectMonolithLevelUp(2, 5)).toEqual({ leveledUp: false, nextSeen: 5 });
  });

  it('sanitiza valores lidos do armazenamento', () => {
    expect(sanitizeMonolithSeen(0)).toBe(0);
    expect(sanitizeMonolithSeen(12)).toBe(12);
    expect(sanitizeMonolithSeen(-1)).toBeNull();
    expect(sanitizeMonolithSeen(13)).toBeNull();
    expect(sanitizeMonolithSeen(2.5)).toBeNull();
    expect(sanitizeMonolithSeen('3')).toBeNull();
    expect(sanitizeMonolithSeen(null)).toBeNull();
  });

  it('formata aria-label e resumo de nitidez no padrão da interface', () => {
    expect(monolithAriaLabel({ level: 6, nextAt: 170, remaining: 14 })).toBe(
      'Monólito nível 6, próxima camada em 14 check-ins'
    );
    expect(monolithAriaLabel({ level: 0, nextAt: 5, remaining: 1 })).toBe(
      'Monólito nível 0, próxima camada em 1 check-in'
    );
    expect(monolithAriaLabel({ level: 12, nextAt: null, remaining: 0 })).toBe('Monólito nível 12, completo');
    expect(monolithClaritySummary(3, 6)).toBe('Nítido: 6 de 7 dias na última semana');
    expect(monolithClaritySummary(0, 1)).toBe('Apagado: 1 de 7 dias na última semana');
  });
});

describe('Monolith SVG (snapshots para níveis 0, 6 e 12)', () => {
  it('renderiza nível 0 com 12 contornos vazados e nenhuma camada preenchida', () => {
    const svg = renderToStaticMarkup(React.createElement(Monolith, { level: 0, clarity: 0, size: 160 }));
    expect(svg).not.toContain('data-monolith-layers');
    expect(svg).toContain('data-monolith-slots="true"');
    expect(svg).toMatchSnapshot();
  });

  it('renderiza nível 6 com 6 camadas preenchidas (mais nova em --color-fg) e opacidade da clarity', () => {
    const svg = renderToStaticMarkup(React.createElement(Monolith, { level: 6, clarity: 2, size: 160 }));
    expect(svg).toContain('data-newest="true"');
    expect(svg).toContain('fill="var(--color-fg)"');
    expect(svg).toContain(`opacity="${CLARITY_OPACITY[2]}"`);
    expect(svg).toMatchSnapshot();
  });

  it('renderiza nível 12 completo (todas as camadas preenchidas, sem contornos vazados)', () => {
    const svg = renderToStaticMarkup(React.createElement(Monolith, { level: 12, clarity: 3, size: 160 }));
    expect(svg).not.toContain('data-monolith-slots');
    expect(svg).toContain('data-monolith-layers="true"');
    expect(svg).toContain('fill="var(--color-fg)"');
    expect(svg).toMatchSnapshot();
  });
});
