import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createSyncScheduler,
  isRetryableSyncError,
  SYNC_DEBOUNCE_MS,
  SYNC_POLL_INTERVAL_MS,
  SYNC_MIN_INTERVAL_MS,
  SYNC_BACKOFF_BASE_MS,
  SYNC_BACKOFF_MAX_MS
} from '@/lib/tasksSyncScheduler';

describe('isRetryableSyncError', () => {
  it('classifica erros de rede, 5xx e 429 como retryables', () => {
    expect(isRetryableSyncError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryableSyncError(new Error('Erro na API do Google Tasks (500): internal'))).toBe(true);
    expect(isRetryableSyncError(new Error('Erro na API do Google Tasks (503): unavailable'))).toBe(true);
    expect(isRetryableSyncError(new Error('Erro na API do Google Tasks (429): rate limit'))).toBe(true);
    expect(
      isRetryableSyncError({
        error: {
          code: 403,
          errors: [{ reason: 'userRateLimitExceeded' }]
        }
      })
    ).toBe(true);
  });

  it('não faz retry automático em 401, 403 sem rate limit, consent_required ou cancelamento', () => {
    expect(isRetryableSyncError(new Error('Erro na API do Google Tasks (401): expired'))).toBe(false);
    expect(isRetryableSyncError(new Error('Erro na API do Google Tasks (403): forbidden'))).toBe(false);
    expect(isRetryableSyncError({ code: 'consent_required' })).toBe(false);
    expect(isRetryableSyncError(new Error('User canceled'))).toBe(false);
  });
});

describe('createSyncScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-10T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('executa sync inicial ao iniciar e faz polling a cada 60 s enquanto visível', async () => {
    const runSync = vi.fn().mockResolvedValue({ ok: true });
    let visible = true;

    const scheduler = createSyncScheduler({
      runSync,
      canRun: () => true,
      isVisible: () => visible
    });

    scheduler.start();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(SYNC_POLL_INTERVAL_MS);
    expect(runSync).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(SYNC_POLL_INTERVAL_MS);
    expect(runSync).toHaveBeenCalledTimes(3);

    scheduler.stop();
    await vi.advanceTimersByTimeAsync(SYNC_POLL_INTERVAL_MS * 2);
    expect(runSync).toHaveBeenCalledTimes(3);
  });

  it('não faz polling enquanto a aba está oculta e sincroniza ao voltar visível', async () => {
    const runSync = vi.fn().mockResolvedValue({ ok: true });
    let visible = false;

    const scheduler = createSyncScheduler({
      runSync,
      canRun: () => true,
      isVisible: () => visible
    });

    scheduler.start();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(SYNC_POLL_INTERVAL_MS * 3);
    expect(runSync).toHaveBeenCalledTimes(0);

    // Volta para a aba visível
    visible = true;
    scheduler.handleVisibilityChange();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(1);

    // Oculta novamente: polling para
    visible = false;
    scheduler.handleVisibilityChange();
    await vi.advanceTimersByTimeAsync(SYNC_POLL_INTERVAL_MS * 3);
    expect(runSync).toHaveBeenCalledTimes(1);

    scheduler.stop();
  });

  it('respeita intervalo mínimo contra rajada de visibilitychange + focus', async () => {
    const runSync = vi.fn().mockResolvedValue({ ok: true });

    const scheduler = createSyncScheduler({
      runSync,
      canRun: () => true,
      isVisible: () => true
    });

    scheduler.start();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(1);

    // Dispara visibilitychange e focus em seguida (dentro do intervalo mínimo)
    await vi.advanceTimersByTimeAsync(1_000);
    scheduler.handleVisibilityChange();
    scheduler.triggerForeground();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(1);

    // Após o intervalo mínimo, permite novo sync
    await vi.advanceTimersByTimeAsync(SYNC_MIN_INTERVAL_MS);
    scheduler.triggerForeground();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(2);

    scheduler.stop();
  });

  it('aplica debounce de 5 s em mudanças locais consecutivas', async () => {
    const runSync = vi.fn().mockResolvedValue({ ok: true });

    const scheduler = createSyncScheduler({
      runSync,
      canRun: () => true,
      isVisible: () => true
    });

    scheduler.triggerLocalChange();
    await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS - 1_000);
    scheduler.triggerLocalChange();
    await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS - 1_000);
    expect(runSync).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(runSync).toHaveBeenCalledTimes(1);

    scheduler.stop();
  });

  it('aplica backoff exponencial em erros retryables e reseta ao ter sucesso', async () => {
    const runSync = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, retryable: true })
      .mockResolvedValueOnce({ ok: false, retryable: true })
      .mockResolvedValueOnce({ ok: true });

    const scheduler = createSyncScheduler({
      runSync,
      canRun: () => true,
      isVisible: () => true
    });

    scheduler.start();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(1);
    expect(scheduler.getConsecutiveFailures()).toBe(1);

    // Dentro do primeiro backoff (10 s) não dispara
    await vi.advanceTimersByTimeAsync(SYNC_BACKOFF_BASE_MS - 1_000);
    scheduler.triggerForeground();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(1);

    // Depois de 10 s dispara e falha -> segundo backoff dobra (20 s)
    await vi.advanceTimersByTimeAsync(1_000);
    scheduler.triggerForeground();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(2);
    expect(scheduler.getConsecutiveFailures()).toBe(2);
    expect(scheduler.getNextAllowedAt() - Date.now()).toBe(Math.min(SYNC_BACKOFF_MAX_MS, SYNC_BACKOFF_BASE_MS * 2));

    // Depois de 20 s dispara e tem sucesso -> reseta backoff
    await vi.advanceTimersByTimeAsync(SYNC_BACKOFF_BASE_MS * 2);
    scheduler.triggerForeground();
    await Promise.resolve();
    expect(runSync).toHaveBeenCalledTimes(3);
    expect(scheduler.getConsecutiveFailures()).toBe(0);
    expect(scheduler.getNextAllowedAt()).toBe(0);

    scheduler.stop();
  });

  it('não permite syncs concorrentes enquanto um está em andamento', async () => {
    let resolveSync!: () => void;
    const runSync = vi.fn().mockImplementation(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveSync = () => resolve({ ok: true });
        })
    );

    const scheduler = createSyncScheduler({
      runSync,
      canRun: () => true,
      isVisible: () => true
    });

    scheduler.start();
    scheduler.triggerForeground();
    void scheduler.triggerNow();
    expect(runSync).toHaveBeenCalledTimes(1);

    resolveSync();
    await Promise.resolve();
    scheduler.stop();
  });

  it('triggerNow ignora debounce e backoff (sync manual / reconexão)', async () => {
    const runSync = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, retryable: true })
      .mockResolvedValueOnce({ ok: true });

    const scheduler = createSyncScheduler({
      runSync,
      canRun: () => true,
      isVisible: () => true
    });

    scheduler.start();
    await Promise.resolve();
    expect(scheduler.getConsecutiveFailures()).toBe(1);

    const outcome = await scheduler.triggerNow();
    expect(outcome.ok).toBe(true);
    expect(runSync).toHaveBeenCalledTimes(2);
    expect(scheduler.getConsecutiveFailures()).toBe(0);

    scheduler.stop();
  });
});
