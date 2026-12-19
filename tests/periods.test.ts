import { describe, it, expect } from 'vitest';
import {
  countSectionDone,
  getCurrentPeriod,
  groupHabitsByPeriod,
  isSectionComplete,
  normalizePeriod
} from '@/lib/periods';
import { getEffectiveCompletedIds } from '@/lib/avoid';
import { type Habit } from '@/types/habit';

const habit = (id: string, period?: unknown): Habit => ({
  id,
  title: id,
  category: 'Geral',
  icon: 'target',
  frequency: [0, 1, 2, 3, 4, 5, 6],
  createdAt: 0,
  ...(period !== undefined ? { period: period as Habit['period'] } : {})
});

describe('periods', () => {
  it('normaliza valores antigos ou inválidos para any', () => {
    expect(normalizePeriod(undefined)).toBe('any');
    expect(normalizePeriod('madrugada')).toBe('any');
    expect(normalizePeriod(null)).toBe('any');
    expect(normalizePeriod('morning')).toBe('morning');
  });

  it('detecta o período atual pelas fronteiras da hora', () => {
    const at = (h: number, m = 0) => getCurrentPeriod(new Date(2025, 5, 15, h, m));
    expect(at(4, 59)).toBe('evening');
    expect(at(5, 0)).toBe('morning');
    expect(at(11, 59)).toBe('morning');
    expect(at(12, 0)).toBe('afternoon');
    expect(at(17, 59)).toBe('afternoon');
    expect(at(18, 0)).toBe('evening');
    expect(at(0, 0)).toBe('evening');
  });

  it('não agrupa quando todos são any (ou sem o campo)', () => {
    const r = groupHabitsByPeriod([habit('a'), habit('b', 'any'), habit('c', 'lixo')]);
    expect(r.grouped).toBe(false);
    expect(r.sections).toHaveLength(1);
    expect(r.sections[0].period).toBe('any');
    expect(r.sections[0].habits.map((h) => h.id)).toEqual(['a', 'b', 'c']);
  });

  it('agrupa na ordem do dia, omite seções vazias e preserva a ordem interna', () => {
    const r = groupHabitsByPeriod([
      habit('n1', 'evening'),
      habit('x1'),
      habit('m1', 'morning'),
      habit('n2', 'evening'),
      habit('m2', 'morning')
    ]);
    expect(r.grouped).toBe(true);
    expect(r.sections.map((s) => s.period)).toEqual(['morning', 'evening', 'any']);
    expect(r.sections[0].habits.map((h) => h.id)).toEqual(['m1', 'm2']);
    expect(r.sections[1].habits.map((h) => h.id)).toEqual(['n1', 'n2']);
  });

  it('lista vazia não gera seções', () => {
    expect(groupHabitsByPeriod([])).toEqual({ grouped: false, sections: [] });
  });

  it('seção concluída exige hábitos e todos feitos', () => {
    const section = { period: 'morning' as const, habits: [habit('a'), habit('b')] };
    expect(isSectionComplete(section, ['a'])).toBe(false);
    expect(isSectionComplete(section, ['a', 'b', 'z'])).toBe(true);
    expect(isSectionComplete({ period: 'any', habits: [] }, [])).toBe(false);
  });

  it('contador do período conta hábitos Evitar limpos de forma consistente com o progresso diário (B4a)', () => {
    const today = new Date(2025, 5, 18, 12);
    const todayKey = '2025-06-18';
    const buildHabit: Habit = { ...habit('b1', 'any'), kind: 'build', createdAt: new Date(2025, 5, 1).getTime() };
    const avoidHabit: Habit = { ...habit('a1', 'any'), kind: 'avoid', createdAt: new Date(2025, 5, 1).getTime() };
    const section = { period: 'any' as const, habits: [buildHabit, avoidHabit] };

    // Evitar limpo + Construir pendente -> 1/2
    const cleanDoneIds = getEffectiveCompletedIds([buildHabit, avoidHabit], todayKey, {}, {}, today);
    expect(countSectionDone(section, cleanDoneIds)).toBe(1);

    // Evitar limpo + Construir concluído -> 2/2
    const allDoneIds = getEffectiveCompletedIds([buildHabit, avoidHabit], todayKey, { [todayKey]: ['b1'] }, {}, today);
    expect(countSectionDone(section, allDoneIds)).toBe(2);

    // Evitar com escorregão + Construir pendente -> 0/2
    const slippedDoneIds = getEffectiveCompletedIds(
      [buildHabit, avoidHabit],
      todayKey,
      {},
      { [todayKey]: ['a1'] },
      today
    );
    expect(countSectionDone(section, slippedDoneIds)).toBe(0);

    // Seção só com Evitar limpo -> 1/1 no contador, mas sem recolher via isSectionComplete(logs)
    const avoidOnlySection = { period: 'any' as const, habits: [avoidHabit] };
    expect(countSectionDone(avoidOnlySection, cleanDoneIds)).toBe(1);
    expect(isSectionComplete(avoidOnlySection, [])).toBe(false);
  });
});
