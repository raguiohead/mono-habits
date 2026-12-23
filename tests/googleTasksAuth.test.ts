import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockAuthorize = vi.fn();

vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    registerPlugin: (name: string, opts?: any) => {
      if (name === 'GoogleTasksAuth') {
        return {
          authorize: (...args: any[]) => mockAuthorize(...args)
        };
      }
      return actual.registerPlugin(name, opts);
    }
  };
});

import { Capacitor } from '@capacitor/core';
import {
  getGoogleToken,
  getTasksToken,
  getCalendarToken,
  hasValidGoogleToken,
  hasValidTasksToken,
  hasValidCalendarToken,
  hasCalendarScopes,
  formatPartialCalendarConsentMessage,
  canSyncCalendarInBackground,
  clearGoogleToken,
  clearTasksToken,
  clearCalendarToken,
  classifyGoogleTasksError,
  formatGoogleCalendarError,
  canSyncInBackground,
  TASKS_SCOPE,
  CALENDAR_LIST_READONLY_SCOPE,
  CALENDAR_EVENTS_READONLY_SCOPE,
  CALENDAR_SCOPES,
  CALENDAR_READONLY_SCOPE
} from '@/lib/googleTasksAuth';

describe('googleTasksAuth token flow', () => {
  beforeEach(() => {
    clearGoogleToken();
    vi.restoreAllMocks();
    mockAuthorize.mockReset();
    (globalThis as any).window = globalThis;
  });

  describe('no ambiente nativo (Android)', () => {
    beforeEach(() => {
      vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    });

    it('getTasksToken({ interactive: false }) solicita token silenciosamente ao plugin', async () => {
      mockAuthorize.mockResolvedValue({
        accessToken: 'silent-native-token-123'
      });

      const token = await getTasksToken({ interactive: false });

      expect(mockAuthorize).toHaveBeenCalledWith({ interactive: false });
      expect(token).toBe('silent-native-token-123');
      expect(hasValidTasksToken()).toBe(true);

      // Segunda chamada reutiliza cache em memória sem invocar o plugin novamente
      const cached = await getTasksToken({ interactive: false });
      expect(cached).toBe('silent-native-token-123');
      expect(mockAuthorize).toHaveBeenCalledTimes(1);
    });

    it('getTasksToken({ interactive: true }) passa interactive: true ao plugin nativo', async () => {
      mockAuthorize.mockResolvedValue({
        accessToken: 'interactive-native-token-456'
      });

      const token = await getTasksToken({ interactive: true });

      expect(mockAuthorize).toHaveBeenCalledWith({ interactive: true });
      expect(token).toBe('interactive-native-token-456');
    });

    it('quando o plugin nativo rejeita com consent_required, lança erro classificado', async () => {
      const pluginError: any = new Error('Consent required');
      pluginError.code = 'consent_required';

      mockAuthorize.mockRejectedValue(pluginError);

      await expect(getTasksToken({ interactive: false })).rejects.toThrow('Consent required');

      try {
        await getTasksToken({ interactive: false });
      } catch (err) {
        expect(classifyGoogleTasksError(err)).toBe('consent_required');
      }
    });

    it('quando o plugin nativo retorna accessToken vazio, lança erro', async () => {
      mockAuthorize.mockResolvedValue({
        accessToken: ''
      });

      await expect(getTasksToken({ interactive: false })).rejects.toThrow(
        /não retornou o accessToken/i
      );
    });

    it('clearTasksToken limpa o token em memória', async () => {
      mockAuthorize.mockResolvedValue({
        accessToken: 'temp-token'
      });

      await getTasksToken({ interactive: false });
      expect(hasValidTasksToken()).toBe(true);

      clearTasksToken();
      expect(hasValidTasksToken()).toBe(false);
    });
  });

  describe('no ambiente Web', () => {
    beforeEach(() => {
      vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    });

    it('utiliza Google Identity Services com prompt "none" no modo silencioso', async () => {
      let requestedPrompt = '';
      const mockInitTokenClient = vi.fn().mockImplementation((config) => {
        return {
          requestAccessToken: ({ prompt }: { prompt: string }) => {
            requestedPrompt = prompt;
            config.callback({ access_token: 'web-silent-token-789', expires_in: 3600 });
          }
        };
      });

      (globalThis as any).google = {
        accounts: {
          oauth2: {
            initTokenClient: mockInitTokenClient
          }
        }
      };

      const token = await getTasksToken({ interactive: false });
      expect(token).toBe('web-silent-token-789');
      expect(requestedPrompt).toBe('none');
    });

    it('utiliza Google Identity Services com prompt vazio "" no modo interativo e envia hint quando informado', async () => {
      let requestedPrompt = 'unset';
      let capturedConfig: any = null;
      const mockInitTokenClient = vi.fn().mockImplementation((config) => {
        capturedConfig = config;
        return {
          requestAccessToken: ({ prompt }: { prompt: string }) => {
            requestedPrompt = prompt;
            config.callback({ access_token: 'web-interactive-token-321', expires_in: 3600 });
          }
        };
      });

      (globalThis as any).google = {
        accounts: {
          oauth2: {
            initTokenClient: mockInitTokenClient
          }
        }
      };

      const token = await getTasksToken({ interactive: true, loginHint: 'user@example.com' });
      expect(token).toBe('web-interactive-token-321');
      expect(requestedPrompt).toBe('');
      expect(capturedConfig?.hint).toBe('user@example.com');
    });
  });
});

describe('canSyncInBackground', () => {
  beforeEach(() => {
    clearTasksToken();
    vi.restoreAllMocks();
  });

  it('permite sync em background no Android mesmo sem token em memória (token silencioso)', () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    expect(canSyncInBackground()).toBe(true);
  });

  it('na web sem token válido não tenta (o GIS abriria popup sem gesto do usuário)', () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    expect(hasValidTasksToken()).toBe(false);
    expect(canSyncInBackground()).toBe(false);
  });
});

describe('getGoogleToken com cache isolado por escopo', () => {
  beforeEach(() => {
    clearGoogleToken();
    vi.restoreAllMocks();
    mockAuthorize.mockReset();
    (globalThis as any).window = globalThis;
  });

  it('mantém tokens separados para Tasks e Calendar no Android sem misturar cache', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);

    mockAuthorize
      .mockResolvedValueOnce({ accessToken: 'token-tasks-1' })
      .mockResolvedValueOnce({ accessToken: 'token-calendar-1' });

    const tasksToken = await getTasksToken({ interactive: false });
    const calendarToken = await getCalendarToken({ interactive: true });

    expect(tasksToken).toBe('token-tasks-1');
    expect(calendarToken).toBe('token-calendar-1');
    expect(mockAuthorize).toHaveBeenNthCalledWith(1, { interactive: false });
    expect(mockAuthorize).toHaveBeenNthCalledWith(2, {
      interactive: true,
      scopes: [...CALENDAR_SCOPES].sort()
    });

    // Reutiliza o cache correto para cada escopo
    expect(await getTasksToken({ interactive: false })).toBe('token-tasks-1');
    expect(await getCalendarToken({ interactive: false })).toBe('token-calendar-1');
    expect(mockAuthorize).toHaveBeenCalledTimes(2);

    // Limpar só o token da agenda não afeta o token do Tasks
    clearCalendarToken();
    expect(hasValidCalendarToken()).toBe(false);
    expect(hasValidTasksToken()).toBe(true);
    expect(await getTasksToken({ interactive: false })).toBe('token-tasks-1');
    expect(mockAuthorize).toHaveBeenCalledTimes(2);
  });

  it('normaliza a ordem dos escopos na chave de cache', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    mockAuthorize.mockResolvedValueOnce({ accessToken: 'token-combo' });

    const t1 = await getGoogleToken({
      scopes: [CALENDAR_READONLY_SCOPE, TASKS_SCOPE],
      interactive: true
    });
    const t2 = await getGoogleToken({
      scopes: [TASKS_SCOPE, CALENDAR_READONLY_SCOPE],
      interactive: false
    });

    expect(t1).toBe('token-combo');
    expect(t2).toBe('token-combo');
    expect(hasValidGoogleToken([TASKS_SCOPE, CALENDAR_READONLY_SCOPE])).toBe(true);
    expect(mockAuthorize).toHaveBeenCalledTimes(1);
  });

  it('na web solicita cada escopo separadamente via GIS sem sobrescrever o outro', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    const requestedScopes: string[] = [];

    (globalThis as any).google = {
      accounts: {
        oauth2: {
          initTokenClient: vi.fn().mockImplementation((config) => {
            requestedScopes.push(config.scope);
            return {
              requestAccessToken: () => {
                const token = config.scope.includes('calendar') ? 'web-cal-token' : 'web-tasks-token';
                config.callback({ access_token: token, expires_in: 3600 });
              }
            };
          })
        }
      }
    };

    const tTasks = await getTasksToken({ interactive: true });
    const tCal = await getCalendarToken({ interactive: true });

    expect(tTasks).toBe('web-tasks-token');
    expect(tCal).toBe('web-cal-token');
    expect(requestedScopes).toEqual([TASKS_SCOPE, [...CALENDAR_SCOPES].sort().join(' ')]);
    expect(await getTasksToken({ interactive: false })).toBe('web-tasks-token');
    expect(await getCalendarToken({ interactive: false })).toBe('web-cal-token');
  });

  it('formatGoogleCalendarError classifica erros no mesmo padrão do Google Tasks', () => {
    expect(formatGoogleCalendarError({ code: '16', message: 'User canceled' })).toBeNull();
    expect(formatGoogleCalendarError(new Error('Erro (403) SERVICE_DISABLED'))).toMatch(/Google Agenda está desativada/i);
    expect(formatGoogleCalendarError(new Error('access_denied'))).toMatch(/Permissão para ler o Google Agenda/i);
    expect(formatGoogleCalendarError(new Error('Failed to fetch'))).toMatch(/Sem conexão/i);
  });

  it('hasCalendarScopes aceita os dois escopos estreitos e o legado calendar.readonly como equivalente', () => {
    expect(hasCalendarScopes([CALENDAR_LIST_READONLY_SCOPE, CALENDAR_EVENTS_READONLY_SCOPE])).toEqual({
      ok: true,
      calendarList: true,
      events: true,
      legacy: false
    });
    expect(hasCalendarScopes([CALENDAR_READONLY_SCOPE])).toEqual({
      ok: true,
      calendarList: true,
      events: true,
      legacy: true
    });
    expect(hasCalendarScopes([CALENDAR_LIST_READONLY_SCOPE])).toEqual({
      ok: false,
      calendarList: true,
      events: false,
      legacy: false
    });
    expect(hasCalendarScopes([CALENDAR_EVENTS_READONLY_SCOPE])).toEqual({
      ok: false,
      calendarList: false,
      events: true,
      legacy: false
    });
    expect(hasCalendarScopes([])).toEqual({
      ok: false,
      calendarList: false,
      events: false,
      legacy: false
    });
  });

  it('trata consentimento parcial na web com erro claro e sem gravar token no cache', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    (globalThis as any).google = {
      accounts: {
        oauth2: {
          initTokenClient: vi.fn().mockImplementation((config) => ({
            requestAccessToken: () => {
              config.callback({
                access_token: 'partial-token',
                expires_in: 3600,
                scope: CALENDAR_EVENTS_READONLY_SCOPE
              });
            }
          }))
        }
      }
    };

    let caught: unknown;
    try {
      await getCalendarToken({ interactive: true });
    } catch (err) {
      caught = err;
    }

    expect(classifyGoogleTasksError(caught)).toBe('partial_consent');
    expect(formatGoogleCalendarError(caught)).toBe(
      formatPartialCalendarConsentMessage({ calendarList: false, events: true })
    );
    expect(hasValidCalendarToken()).toBe(false);
  });

  it('trata consentimento parcial no Android com erro claro e sem gravar token no cache', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    mockAuthorize.mockResolvedValueOnce({
      accessToken: 'partial-native-token',
      grantedScopes: [CALENDAR_LIST_READONLY_SCOPE]
    });

    let caught: unknown;
    try {
      await getCalendarToken({ interactive: true });
    } catch (err) {
      caught = err;
    }

    expect(classifyGoogleTasksError(caught)).toBe('partial_consent');
    expect(formatGoogleCalendarError(caught)).toBe(
      formatPartialCalendarConsentMessage({ calendarList: true, events: false })
    );
    expect(hasValidCalendarToken()).toBe(false);
  });

  it('aceita token legado calendar.readonly como equivalente sem pedir novo consentimento', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    (globalThis as any).google = {
      accounts: {
        oauth2: {
          initTokenClient: vi.fn().mockImplementation((config) => ({
            requestAccessToken: () => {
              config.callback({
                access_token: 'legacy-cal-token',
                expires_in: 3600,
                scope: CALENDAR_READONLY_SCOPE
              });
            }
          }))
        }
      }
    };

    const token = await getCalendarToken({ interactive: true });
    expect(token).toBe('legacy-cal-token');
    expect(hasValidCalendarToken()).toBe(true);
    expect(canSyncCalendarInBackground()).toBe(true);
    // Reutiliza o cache legado na chamada seguinte com os escopos estreitos
    expect(await getCalendarToken({ interactive: false })).toBe('legacy-cal-token');

    clearCalendarToken();
    expect(hasValidCalendarToken()).toBe(false);
  });
});
