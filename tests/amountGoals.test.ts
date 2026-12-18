import { describe, it, expect, beforeEach } from 'vitest';
import {
  amountLabel,
  amountProgressRatio,
  evaluateAmountCompletion,
  getAmountStep,
  getProgress,
  isAmountComplete,
  normalizeAmountGoal,
  sanitizeProgress,
  setProgress,
  withNormalizedAmountGoal
} from '@/lib/amountGoals';
import {
  clearLocalAccountData,
  clearLocalUserData,
  loadLocalHabits,
  loadLocalProgress,
  saveLocalHabits,
  saveLocalProgress
} from '@/lib/storage';
import { type Habit, type ProgressMap } from '@/types/habit';

const KEY = '2026-10-19';

const habit = (over: Partial<Habit> = {}): Habit => ({
  id: 'h-water',
  title: 'Beber água',
  category: 'Saúde',
  icon: 'droplets',
  frequency: [0, 1, 2, 3, 4, 5, 6],
  createdAt: 1760000000000,
  amountGoal: { type: 'count', target: 8, unit: 'copos' },
  ...over
});

describe('normalizeAmountGoal', () => {
  it('aceita metas válidas e aplica limites de target (1..1000), unit (<=12) e step (1..100)', () => {
    expect(normalizeAmountGoal({ type: 'count', target: 8, unit: 'copos' })).toEqual({
      type: 'count',
      target: 8,
      unit: 'copos'
    });
    expect(normalizeAmountGoal({ type: 'count', target: 0 })).toEqual({ type: 'count', target: 1 });
    expect(normalizeAmountGoal({ type: 'count', target: 5000 })).toEqual({ type: 'count', target: 1000 });
    expect(normalizeAmountGoal({ type: 'count', target: 7.6 })).toEqual({ type: 'count', target: 8 });
    expect(normalizeAmountGoal({ type: 'count', target: 10, unit: '  quilômetros extras  ' })).toEqual({
      type: 'count',
      target: 10,
      unit: 'quilômetros'
    });
    expect(normalizeAmountGoal({ type: 'count', target: 10, unit: '   ' })).toEqual({
      type: 'count',
      target: 10
    });
    expect(normalizeAmountGoal({ type: 'minutes', target: 30, unit: 'ignorado' })).toEqual({
      type: 'minutes',
      target: 30
    });
    expect(normalizeAmountGoal({ type: 'count', target: 8, step: 0 })).toEqual({
      type: 'count',
      target: 8,
      step: 1
    });
    expect(normalizeAmountGoal({ type: 'minutes', target: 60, step: 250 })).toEqual({
      type: 'minutes',
      target: 60,
      step: 100
    });
  });

  it('rejeita dados inválidos', () => {
    expect(normalizeAmountGoal(undefined)).toBeUndefined();
    expect(normalizeAmountGoal(null)).toBeUndefined();
    expect(normalizeAmountGoal('8 copos')).toBeUndefined();
    expect(normalizeAmountGoal({ type: 'hours', target: 2 })).toBeUndefined();
    expect(normalizeAmountGoal({ type: 'count', target: '8' })).toBeUndefined();
    expect(normalizeAmountGoal({ type: 'count', target: NaN })).toBeUndefined();
    expect(normalizeAmountGoal({ type: 'minutes', target: Infinity })).toBeUndefined();
  });
});

describe('getAmountStep', () => {
  it('usa padrão 1 para count e 5 para minutes, respeitando step explícito', () => {
    expect(getAmountStep({ type: 'count', target: 8 })).toBe(1);
    expect(getAmountStep({ type: 'minutes', target: 30 })).toBe(5);
    expect(getAmountStep({ type: 'count', target: 100, step: 10 })).toBe(10);
    expect(getAmountStep({ type: 'minutes', target: 60, step: 15 })).toBe(15);
  });
});

describe('exclusão mútua com pomoGoal e kind: avoid (withNormalizedAmountGoal)', () => {
  it('descarta amountGoal quando o hábito possui pomoGoal', () => {
    const both = habit({
      pomoGoal: { type: 'minutes', target: 25 },
      amountGoal: { type: 'count', target: 8, unit: 'copos' }
    });
    const normalized = withNormalizedAmountGoal(both);
    expect(normalized.pomoGoal).toEqual({ type: 'minutes', target: 25 });
    expect(normalized.amountGoal).toBeUndefined();
  });

  it('descarta amountGoal quando o hábito é do tipo avoid', () => {
    const avoidHabit = habit({
      kind: 'avoid',
      amountGoal: { type: 'count', target: 8, unit: 'copos' }
    });
    const normalized = withNormalizedAmountGoal(avoidHabit);
    expect(normalized.kind).toBe('avoid');
    expect(normalized.amountGoal).toBeUndefined();
  });

  it('mantém hábitos antigos sem amountGoal inalterados e limpa amountGoal inválido', () => {
    const legacy = habit({ amountGoal: undefined });
    delete legacy.amountGoal;
    expect(withNormalizedAmountGoal(legacy)).toBe(legacy);

    const invalid = { ...habit(), amountGoal: { type: 'invalid', target: 10 } };
    expect(withNormalizedAmountGoal(invalid).amountGoal).toBeUndefined();
  });
});

describe('getProgress e setProgress', () => {
  it('retorna 0 quando ausente e grava valores dentro de [0, 10 × target]', () => {
    let map: ProgressMap = {};
    expect(getProgress(map, KEY, 'h-water')).toBe(0);

    map = setProgress(map, KEY, 'h-water', 3, 8);
    expect(getProgress(map, KEY, 'h-water')).toBe(3);

    // Limite superior: 10 × target (80)
    map = setProgress(map, KEY, 'h-water', 999, 8);
    expect(getProgress(map, KEY, 'h-water')).toBe(80);

    // Limite inferior: 0 (e remove a entrada e a data vazia)
    map = setProgress(map, KEY, 'h-water', -5, 8);
    expect(getProgress(map, KEY, 'h-water')).toBe(0);
    expect(map).toEqual({});
  });

  it('preserva outros hábitos do mesmo dia ao zerar um deles', () => {
    let map: ProgressMap = {};
    map = setProgress(map, KEY, 'h-water', 4, 8);
    map = setProgress(map, KEY, 'h-read', 20, 30);

    map = setProgress(map, KEY, 'h-water', 0, 8);
    expect(map).toEqual({ [KEY]: { 'h-read': 20 } });
  });

  it('ignora valores não finitos sem alterar o mapa', () => {
    const initial: ProgressMap = { [KEY]: { 'h-water': 3 } };
    expect(setProgress(initial, KEY, 'h-water', NaN, 8)).toBe(initial);
    expect(setProgress(initial, KEY, 'h-water', Infinity, 8)).toBe(initial);
  });
});

describe('conclusão e desconclusão ao cruzar a meta', () => {
  const water = habit({ amountGoal: { type: 'count', target: 8, unit: 'copos' } });

  it('marca como concluído ao atingir ou ultrapassar a meta e desmarca ao cair abaixo', () => {
    expect(isAmountComplete(water, 0)).toBe(false);
    expect(isAmountComplete(water, 7)).toBe(false);
    expect(isAmountComplete(water, 8)).toBe(true);
    expect(isAmountComplete(water, 12)).toBe(true);
    expect(isAmountComplete(habit({ amountGoal: undefined }), 10)).toBe(false);

    // Subindo de 7 -> 8 (não concluído -> concluído)
    expect(evaluateAmountCompletion(water, 7, false)).toBe('none');
    expect(evaluateAmountCompletion(water, 8, false)).toBe('complete');

    // Já concluído, indo de 8 -> 9: não dispara conclusão de novo
    expect(evaluateAmountCompletion(water, 9, true)).toBe('none');

    // Voltando de 8 -> 7 (concluído -> incompleto)
    expect(evaluateAmountCompletion(water, 7, true)).toBe('uncomplete');
    expect(evaluateAmountCompletion(water, 0, true)).toBe('uncomplete');
  });

  it('calcula a proporção de preenchimento entre 0 e 1', () => {
    expect(amountProgressRatio(water, 0)).toBe(0);
    expect(amountProgressRatio(water, 3)).toBeCloseTo(3 / 8);
    expect(amountProgressRatio(water, 8)).toBe(1);
    expect(amountProgressRatio(water, 15)).toBe(1);
    expect(amountProgressRatio(water, -2)).toBe(0);
  });
});

describe('amountLabel', () => {
  it('formata quantidade com unidade, sem unidade e tempo em minutos', () => {
    const water = habit({ amountGoal: { type: 'count', target: 8, unit: 'copos' } });
    const pages = habit({ amountGoal: { type: 'count', target: 20 } });
    const reading = habit({ amountGoal: { type: 'minutes', target: 30 } });

    expect(amountLabel(water, 3)).toBe('3/8 copos');
    expect(amountLabel(water, 0)).toBe('0/8 copos');
    expect(amountLabel(pages, 12)).toBe('12/20');
    expect(amountLabel(reading, 20)).toBe('20/30 min');
    expect(amountLabel(habit({ amountGoal: undefined }), 5)).toBe('');
  });

  it('no Modo Discreto exibe apenas os números, sem a unidade', () => {
    const water = habit({ amountGoal: { type: 'count', target: 8, unit: 'copos' } });
    const reading = habit({ amountGoal: { type: 'minutes', target: 30 } });

    expect(amountLabel(water, 3, true)).toBe('3/8');
    expect(amountLabel(reading, 20, true)).toBe('20/30');
  });
});

describe('sanitizeProgress e persistência local', () => {
  const store = new Map<string, string>();
  const memoryStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    }
  };

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage, configurable: true, writable: true });
    localStorage.clear();
  });

  it('sanitiza chaves de data e valores inválidos', () => {
    expect(
      sanitizeProgress({
        '2026-10-19': { 'h-1': 5, 'h-zero': 0, 'h-neg': -2, 'h-str': '3', '': 4, 'h-huge': 99999 },
        'data-invalida': { 'h-1': 2 },
        '2026-10-20': 'nao-mapa',
        '2026-10-21': { 'h-zero': 0 }
      })
    ).toEqual({
      '2026-10-19': { 'h-1': 5, 'h-huge': 10000 }
    });
    expect(sanitizeProgress(null)).toEqual({});
    expect(sanitizeProgress([])).toEqual({});
  });

  it('salva, carrega e limpa progresso no localStorage e normaliza hábitos na leitura', () => {
    saveLocalProgress({ [KEY]: { 'h-water': 6 } });
    expect(loadLocalProgress()).toEqual({ [KEY]: { 'h-water': 6 } });

    clearLocalAccountData();
    expect(loadLocalProgress()).toEqual({});

    saveLocalProgress({ [KEY]: { 'h-water': 4 } });
    clearLocalUserData();
    expect(loadLocalProgress()).toEqual({});

    saveLocalHabits([
      habit({
        id: 'h-conflict',
        pomoGoal: { type: 'minutes', target: 30 },
        amountGoal: { type: 'count', target: 8, unit: 'copos' }
      })
    ]);
    const loaded = loadLocalHabits();
    expect(loaded[0].pomoGoal).toEqual({ type: 'minutes', target: 30 });
    expect(loaded[0].amountGoal).toBeUndefined();
  });
});
