import { describe, expect, it, vi } from 'vitest';
import { runToggleArchiveHabit, type ArchiveToastAction } from '@/lib/archiveHabit';
import { type Habit } from '@/types/habit';

const makeHabit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'h1',
  title: 'Ler 20 páginas',
  category: 'Intelecto',
  icon: 'book',
  frequency: [0, 1, 2, 3, 4, 5, 6],
  archived: false,
  createdAt: 1000,
  ...overrides
});

describe('runToggleArchiveHabit', () => {
  it('exibe toast com Desfazer imediatamente mesmo quando a gravação remota nunca resolve', () => {
    let list: Habit[] = [makeHabit()];
    const neverResolves = vi.fn(() => new Promise<void>(() => {}));
    const toastMessages: string[] = [];
    let capturedAction: ArchiveToastAction | undefined;

    runToggleArchiveHabit({
      habitId: 'h1',
      nextArchived: true,
      applyLocal: (id, archived) => {
        const current = list.find((h) => h.id === id);
        if (!current) return null;
        const updated = { ...current, archived };
        list = list.map((h) => (h.id === id ? updated : h));
        return updated;
      },
      persistRemote: neverResolves,
      showToast: (msg, action) => {
        toastMessages.push(msg);
        capturedAction = action;
      }
    });

    // Local atualizado e toast mostrado na hora, sem esperar a promessa remota
    expect(list[0].archived).toBe(true);
    expect(neverResolves).toHaveBeenCalledTimes(1);
    expect(toastMessages).toEqual(['Hábito arquivado.']);
    expect(capturedAction?.label).toBe('Desfazer');

    // Desfazer também mostra "Hábito restaurado." na hora mesmo com nuvem pendente
    capturedAction?.onClick();
    expect(list[0].archived).toBe(false);
    expect(neverResolves).toHaveBeenCalledTimes(2);
    expect(toastMessages).toEqual(['Hábito arquivado.', 'Hábito restaurado.']);
  });

  it('ao desfazer, aplica archived: false sobre a versão atual preservando edições feitas enquanto o toast estava aberto', () => {
    let list: Habit[] = [makeHabit({ title: 'Título antigo' })];
    const remoteCalls: Habit[] = [];
    let capturedAction: ArchiveToastAction | undefined;

    runToggleArchiveHabit({
      habitId: 'h1',
      nextArchived: true,
      applyLocal: (id, archived) => {
        const current = list.find((h) => h.id === id);
        if (!current) return null;
        const updated = { ...current, archived };
        list = list.map((h) => (h.id === id ? updated : h));
        return updated;
      },
      persistRemote: async (habit) => {
        remoteCalls.push(habit);
      },
      showToast: (_msg, action) => {
        capturedAction = action;
      }
    });

    // Usuário edita o título enquanto o toast está na tela
    list = list.map((h) => (h.id === 'h1' ? { ...h, title: 'Título editado' } : h));

    capturedAction?.onClick();
    expect(list[0].archived).toBe(false);
    expect(list[0].title).toBe('Título editado');
    expect(remoteCalls[1]).toMatchObject({ id: 'h1', title: 'Título editado', archived: false });

    // Chamar Desfazer uma segunda vez não faz nada
    capturedAction?.onClick();
    expect(remoteCalls).toHaveLength(2);
  });

  it('trata erros da gravação em nuvem sem quebrar o aviso local', async () => {
    let list: Habit[] = [makeHabit()];
    const onRemoteError = vi.fn();
    const showToast = vi.fn();

    runToggleArchiveHabit({
      habitId: 'h1',
      nextArchived: true,
      applyLocal: (id, archived) => {
        const current = list.find((h) => h.id === id);
        if (!current) return null;
        const updated = { ...current, archived };
        list = list.map((h) => (h.id === id ? updated : h));
        return updated;
      },
      persistRemote: async () => {
        throw new Error('offline');
      },
      showToast,
      onRemoteError
    });

    expect(showToast).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(onRemoteError).toHaveBeenCalledTimes(1);
  });

  it('ao restaurar diretamente, mostra toast sem ação de Desfazer', () => {
    let list: Habit[] = [makeHabit({ archived: true })];
    const showToast = vi.fn();

    runToggleArchiveHabit({
      habitId: 'h1',
      nextArchived: false,
      applyLocal: (id, archived) => {
        const current = list.find((h) => h.id === id);
        if (!current) return null;
        const updated = { ...current, archived };
        list = list.map((h) => (h.id === id ? updated : h));
        return updated;
      },
      showToast
    });

    expect(list[0].archived).toBe(false);
    expect(showToast).toHaveBeenCalledWith('Hábito restaurado.');
  });
});
