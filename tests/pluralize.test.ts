import { describe, it, expect } from 'vitest';
import { formatFractionUnit, pluralWord, pluralize } from '@/lib/pluralize';

describe('pluralize (B6)', () => {
  it('escolhe singular apenas para 1 e plural para 0 e >= 2', () => {
    expect(pluralWord(0, 'dia', 'dias')).toBe('dias');
    expect(pluralWord(1, 'dia', 'dias')).toBe('dia');
    expect(pluralWord(2, 'dia', 'dias')).toBe('dias');
    expect(pluralWord(14, 'dia', 'dias')).toBe('dias');
  });

  it('formata contagem + unidade corretamente para dias e pomos', () => {
    expect(pluralize(0, 'dia', 'dias')).toBe('0 dias');
    expect(pluralize(1, 'dia', 'dias')).toBe('1 dia');
    expect(pluralize(7, 'dia', 'dias')).toBe('7 dias');
    expect(pluralize(1, 'pomo', 'pomos')).toBe('1 pomo');
    expect(pluralize(3, 'pomo', 'pomos')).toBe('3 pomos');
  });

  it('formata frações concordando com a meta ("0/1 pomo", "1/1 pomo", "0/2 pomos")', () => {
    expect(formatFractionUnit(0, 1, 'pomo', 'pomos')).toBe('0/1 pomo');
    expect(formatFractionUnit(1, 1, 'pomo', 'pomos')).toBe('1/1 pomo');
    expect(formatFractionUnit(0, 2, 'pomo', 'pomos')).toBe('0/2 pomos');
    expect(formatFractionUnit(1, 3, 'pomo', 'pomos')).toBe('1/3 pomos');
    expect(formatFractionUnit(0, 1, 'foco', 'focos')).toBe('0/1 foco');
    expect(formatFractionUnit(2, 3, 'foco', 'focos')).toBe('2/3 focos');
  });
});
