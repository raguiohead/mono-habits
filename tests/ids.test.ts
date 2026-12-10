import { describe, it, expect, vi, afterEach } from 'vitest';
import { newHabitId } from '@/lib/ids';

describe('newHabitId', () => {
  afterEach(() => vi.restoreAllMocks());

  it('mantém o prefixo habit- e cabe no limite de 100 caracteres das regras do Firestore', () => {
    const id = newHabitId();
    expect(id.startsWith('habit-')).toBe(true);
    expect(id.length).toBeLessThanOrEqual(100);
    expect(id).toMatch(/^habit-[A-Za-z0-9-]+$/);
  });

  it('não repete IDs gerados no mesmo milissegundo', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const ids = new Set(Array.from({ length: 1000 }, () => newHabitId()));
    expect(ids.size).toBe(1000);
  });

  it('funciona sem crypto.randomUUID (ambientes antigos)', () => {
    const original = globalThis.crypto.randomUUID;
    // @ts-expect-error simulando ambiente sem randomUUID
    globalThis.crypto.randomUUID = undefined;
    try {
      const ids = new Set(Array.from({ length: 200 }, () => newHabitId()));
      expect(ids.size).toBe(200);
      for (const id of ids) expect(id).toMatch(/^habit-[A-Za-z0-9-]+$/);
    } finally {
      globalThis.crypto.randomUUID = original;
    }
  });
});
