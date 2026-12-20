import { classifyGoogleTasksError, httpStatusOf } from './googleTasksAuth';

export const SYNC_DEBOUNCE_MS = 5_000;
export const SYNC_POLL_INTERVAL_MS = 60_000;
export const SYNC_MIN_INTERVAL_MS = 5_000;
export const SYNC_BACKOFF_BASE_MS = 10_000;
export const SYNC_BACKOFF_MAX_MS = 5 * 60_000;

/**
 * Indica se o erro de sincronização merece nova tentativa automática com recuo (backoff):
 * erros de rede, HTTP 5xx ou limite de requisições (429).
 */
export function isRetryableSyncError(error: unknown): boolean {
  const kind = classifyGoogleTasksError(error);
  if (kind === 'network' || kind === 'rate_limit') return true;
  const status = httpStatusOf(error);
  return status !== null && status >= 500 && status <= 599;
}

export interface SyncRunOutcome {
  ok: boolean;
  retryable?: boolean;
}

export interface SyncSchedulerOptions {
  /** Executa uma rodada de sincronização */
  runSync: () => Promise<SyncRunOutcome>;
  /** Retorna se há lista conectada, sem conflito e com token utilizável em background */
  canRun: () => boolean;
  /** Retorna se a aba/janela está visível */
  isVisible: () => boolean;
  debounceMs?: number;
  pollIntervalMs?: number;
  minIntervalMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  now?: () => number;
}

export interface SyncScheduler {
  /** Inicia o polling (quando visível) e dispara o sync inicial se permitido */
  start: () => void;
  /** Para todos os timers pendentes */
  stop: () => void;
  /** Agenda sync após mudança local (debounce de 5 s) */
  triggerLocalChange: () => void;
  /** Atualiza polling e dispara sync ao voltar para a aba/janela visível */
  handleVisibilityChange: () => void;
  /** Dispara sync ao focar a janela ou recuperar a conexão */
  triggerForeground: (opts?: { resetBackoff?: boolean }) => void;
  /** Executa imediatamente ignorando debounce, intervalo mínimo e backoff */
  triggerNow: () => Promise<SyncRunOutcome>;
  /** Número de falhas retryables consecutivas (para testes/diagnóstico) */
  getConsecutiveFailures: () => number;
  /** Próximo timestamp em que o sync automático está liberado */
  getNextAllowedAt: () => number;
}

/**
 * Coordenador de gatilhos automáticos do Google Tasks:
 * - Sync inicial ao abrir
 * - Polling periódico a cada ~60 s apenas com aba visível
 * - Foreground (visibilitychange / focus / online) com intervalo mínimo contra rajadas
 * - Debounce de 5 s após edição local
 * - Recuo exponencial (backoff) em erros de rede/5xx/429
 */
export function createSyncScheduler(opts: SyncSchedulerOptions): SyncScheduler {
  const debounceMs = opts.debounceMs ?? SYNC_DEBOUNCE_MS;
  const pollIntervalMs = opts.pollIntervalMs ?? SYNC_POLL_INTERVAL_MS;
  const minIntervalMs = opts.minIntervalMs ?? SYNC_MIN_INTERVAL_MS;
  const backoffBaseMs = opts.backoffBaseMs ?? SYNC_BACKOFF_BASE_MS;
  const backoffMaxMs = opts.backoffMaxMs ?? SYNC_BACKOFF_MAX_MS;
  const now = opts.now ?? (() => Date.now());

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let inFlight = false;
  let lastAttemptAt = 0;
  let consecutiveFailures = 0;
  let nextAllowedAt = 0;
  let active = false;

  const clearDebounce = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const stopPolling = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPolling = () => {
    if (!active || pollTimer !== null || !opts.isVisible()) return;
    pollTimer = setInterval(() => {
      if (!opts.isVisible()) {
        stopPolling();
        return;
      }
      void attemptSync({ respectMinInterval: true, respectBackoff: true });
    }, pollIntervalMs);
  };

  const recordOutcome = (outcome: SyncRunOutcome) => {
    if (outcome.ok) {
      consecutiveFailures = 0;
      nextAllowedAt = 0;
      return;
    }
    if (outcome.retryable) {
      consecutiveFailures += 1;
      const delay = Math.min(backoffMaxMs, backoffBaseMs * 2 ** (consecutiveFailures - 1));
      nextAllowedAt = now() + delay;
    }
  };

  const attemptSync = async (flags: {
    respectMinInterval: boolean;
    respectBackoff: boolean;
    requireVisible?: boolean;
  }): Promise<SyncRunOutcome> => {
    if (!opts.canRun()) return { ok: false };
    if (flags.requireVisible !== false && !opts.isVisible()) return { ok: false };
    if (inFlight) return { ok: false };

    const t = now();
    if (flags.respectBackoff && t < nextAllowedAt) return { ok: false };
    if (flags.respectMinInterval && lastAttemptAt > 0 && t - lastAttemptAt < minIntervalMs) {
      return { ok: false };
    }

    inFlight = true;
    lastAttemptAt = t;
    try {
      const outcome = await opts.runSync();
      recordOutcome(outcome);
      return outcome;
    } finally {
      inFlight = false;
    }
  };

  return {
    start: () => {
      active = true;
      if (opts.isVisible()) {
        startPolling();
        void attemptSync({ respectMinInterval: true, respectBackoff: true });
      }
    },
    stop: () => {
      active = false;
      clearDebounce();
      stopPolling();
    },
    triggerLocalChange: () => {
      if (!opts.canRun()) return;
      clearDebounce();
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void attemptSync({ respectMinInterval: false, respectBackoff: true, requireVisible: false });
      }, debounceMs);
    },
    handleVisibilityChange: () => {
      if (!active) return;
      if (opts.isVisible()) {
        startPolling();
        void attemptSync({ respectMinInterval: true, respectBackoff: true });
      } else {
        stopPolling();
      }
    },
    triggerForeground: (fgOpts) => {
      if (!active) return;
      if (fgOpts?.resetBackoff) {
        consecutiveFailures = 0;
        nextAllowedAt = 0;
      }
      if (opts.isVisible()) {
        startPolling();
        void attemptSync({ respectMinInterval: true, respectBackoff: true });
      }
    },
    triggerNow: async () => {
      clearDebounce();
      if (inFlight) return { ok: false };
      inFlight = true;
      lastAttemptAt = now();
      try {
        const outcome = await opts.runSync();
        recordOutcome(outcome);
        return outcome;
      } finally {
        inFlight = false;
      }
    },
    getConsecutiveFailures: () => consecutiveFailures,
    getNextAllowedAt: () => nextAllowedAt
  };
}
