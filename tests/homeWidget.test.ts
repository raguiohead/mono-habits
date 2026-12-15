import { describe, it, expect, vi, beforeEach } from 'vitest';

const { isNativePlatformMock, setSnapshotMock, drainCompletionsMock } = vi.hoisted(() => ({
  isNativePlatformMock: vi.fn<() => boolean>(() => false),
  setSnapshotMock: vi.fn<(opts: { json: string }) => Promise<void>>(async () => {}),
  drainCompletionsMock: vi.fn<() => Promise<{ items?: unknown[] }>>(async () => ({ items: [] }))
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: isNativePlatformMock
  },
  registerPlugin: () => ({
    setSnapshot: setSnapshotMock,
    drainCompletions: drainCompletionsMock
  })
}));

import { syncWidgetSnapshot, drainWidgetCompletions } from '@/lib/homeWidget';
import { WIDGET_SNAPSHOT_VERSION, type WidgetSnapshot } from '@/lib/widgetSnapshot';

const sampleSnapshot: WidgetSnapshot = {
  version: WIDGET_SNAPSHOT_VERSION,
  generatedAt: 1700000000000,
  private: false,
  days: {
    '2026-07-15': {
      done: 1,
      total: 2,
      items: [{ id: 'h1', title: 'Ler', icon: 'book', done: true, hidden: false }]
    }
  }
};

describe('homeWidget bridge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isNativePlatformMock.mockReturnValue(false);
  });

  it('não faz nada fora da plataforma nativa', async () => {
    await syncWidgetSnapshot(sampleSnapshot);
    const items = await drainWidgetCompletions(1700000000000);

    expect(setSnapshotMock).not.toHaveBeenCalled();
    expect(drainCompletionsMock).not.toHaveBeenCalled();
    expect(items).toEqual([]);
  });

  it('envia snapshot serializado em JSON na plataforma nativa', async () => {
    isNativePlatformMock.mockReturnValue(true);

    await syncWidgetSnapshot(sampleSnapshot);

    expect(setSnapshotMock).toHaveBeenCalledTimes(1);
    expect(setSnapshotMock).toHaveBeenCalledWith({ json: JSON.stringify(sampleSnapshot) });
  });

  it('drena, normaliza, deduplica e descarta itens expirados na plataforma nativa', async () => {
    isNativePlatformMock.mockReturnValue(true);
    const now = 1_700_000_000_000;
    drainCompletionsMock.mockResolvedValueOnce({
      items: [
        { habitId: 'h1', dateKey: '2026-07-15', at: now - 1000 },
        { habitId: 'h1', dateKey: '2026-07-15', at: now - 500 }, // duplicado
        { habitId: 'h2', dateKey: '2026-07-10', at: now - 40 * 3600 * 1000 }, // expirado (>36h)
        { habitId: '', dateKey: '2026-07-15', at: now }, // inválido
        { habitId: 'h3', dateKey: '2026-07-15', at: now - 2000 }
      ]
    });

    const items = await drainWidgetCompletions(now);

    expect(items).toEqual([
      { habitId: 'h3', dateKey: '2026-07-15', at: now - 2000 },
      { habitId: 'h1', dateKey: '2026-07-15', at: now - 1000 }
    ]);
  });

  it('trata erros do plugin nativo sem lançar exceção', async () => {
    isNativePlatformMock.mockReturnValue(true);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setSnapshotMock.mockRejectedValueOnce(new Error('plugin error'));
    drainCompletionsMock.mockRejectedValueOnce(new Error('plugin error'));

    await expect(syncWidgetSnapshot(sampleSnapshot)).resolves.toBeUndefined();
    await expect(drainWidgetCompletions()).resolves.toEqual([]);
    expect(warnSpy).toHaveBeenCalledTimes(2);
    warnSpy.mockRestore();
  });
});
