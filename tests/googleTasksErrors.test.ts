import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  isNoCredentialsError,
  isNativeSignInCanceled,
  NO_GOOGLE_ACCOUNTS_MESSAGE
} from '@/lib/firebase';
import {
  isConsentRequiredError,
  classifyGoogleTasksError,
  formatGoogleTasksError,
  formatGoogleCalendarError,
  GOOGLE_TASKS_API_DISABLED_MESSAGE,
  GOOGLE_TASKS_PERMISSION_DENIED_MESSAGE,
  GOOGLE_TASKS_RATE_LIMIT_MESSAGE,
  GOOGLE_TASKS_FORBIDDEN_MESSAGE,
  GOOGLE_TASKS_NETWORK_ERROR_MESSAGE,
  GOOGLE_TASKS_GENERIC_ERROR_MESSAGE,
  GOOGLE_TASKS_CONSENT_REQUIRED_MESSAGE,
  GOOGLE_CALENDAR_API_DISABLED_MESSAGE,
  GOOGLE_CALENDAR_PERMISSION_DENIED_MESSAGE,
  GOOGLE_CALENDAR_RATE_LIMIT_MESSAGE,
  GOOGLE_CALENDAR_FORBIDDEN_MESSAGE
} from '@/lib/googleTasksAuth';

describe('isConsentRequiredError', () => {
  it('detecta erro com code consent_required', () => {
    expect(isConsentRequiredError({ code: 'consent_required' })).toBe(true);
    expect(isConsentRequiredError({ code: 'CONSENT_REQUIRED' })).toBe(true);
  });

  it('detecta em instâncias de Error com mensagem ou code', () => {
    const err = new Error('Consent required');
    (err as any).code = 'consent_required';
    expect(isConsentRequiredError(err)).toBe(true);
    expect(isConsentRequiredError(new Error('Consent required for this scope'))).toBe(true);
  });

  it('detecta em strings contendo consent_required', () => {
    expect(isConsentRequiredError('consent_required')).toBe(true);
    expect(isConsentRequiredError('Error: consent_required by user')).toBe(true);
  });

  it('retorna false para outros erros ou valores nulos', () => {
    expect(isConsentRequiredError(null)).toBe(false);
    expect(isConsentRequiredError(undefined)).toBe(false);
    expect(isConsentRequiredError(new Error('User canceled'))).toBe(false);
    expect(isConsentRequiredError({ code: 403 })).toBe(false);
  });
});

describe('isNoCredentialsError', () => {
  it('detecta erro do Credential Manager 28433 em strings', () => {
    expect(isNoCredentialsError('No credentials available')).toBe(true);
    expect(isNoCredentialsError('[28433] No credentials available')).toBe(true);
    expect(isNoCredentialsError('androidx.credentials.exceptions.GetCredentialException: [28433] No credentials available')).toBe(true);
    expect(isNoCredentialsError('GetCredentialNoCredentialsException')).toBe(true);
    expect(isNoCredentialsError('No credential available')).toBe(true);
  });

  it('detecta em instâncias de Error', () => {
    expect(isNoCredentialsError(new Error('No credentials available'))).toBe(true);
    expect(isNoCredentialsError(new Error('Credential Manager error 28433'))).toBe(true);
  });

  it('detecta em objetos com code ou message', () => {
    expect(isNoCredentialsError({ code: '28433', message: 'No credentials available' })).toBe(true);
    expect(isNoCredentialsError({ code: 28433 })).toBe(true);
    expect(isNoCredentialsError({ errorMessage: 'no credentials available' })).toBe(true);
  });

  it('retorna false para outros erros e nulos', () => {
    expect(isNoCredentialsError(null)).toBe(false);
    expect(isNoCredentialsError(undefined)).toBe(false);
    expect(isNoCredentialsError(new Error('User canceled'))).toBe(false);
    expect(isNoCredentialsError(new Error('Network error'))).toBe(false);
    expect(isNoCredentialsError('Erro 403')).toBe(false);
  });
});

describe('isNativeSignInCanceled', () => {
  it('detecta cancelamento explícito pelo usuário', () => {
    expect(isNativeSignInCanceled('User canceled')).toBe(true);
    expect(isNativeSignInCanceled('user_cancelled')).toBe(true);
    expect(isNativeSignInCanceled(new Error('The user canceled the sign in request'))).toBe(true);
    expect(isNativeSignInCanceled({ code: 'auth/popup-closed-by-user' })).toBe(true);
    expect(isNativeSignInCanceled({ errorMessage: 'popup_closed' })).toBe(true);
  });

  it('não confunde erro de falta de credenciais (28433) com cancelamento', () => {
    expect(isNativeSignInCanceled('No credentials available')).toBe(false);
    expect(isNativeSignInCanceled(new Error('[28433] No credentials available'))).toBe(false);
    expect(isNativeSignInCanceled({ code: '28433', message: 'No credentials available' })).toBe(false);
  });

  it('retorna false para erros gerais ou valores nulos', () => {
    expect(isNativeSignInCanceled(null)).toBe(false);
    expect(isNativeSignInCanceled(undefined)).toBe(false);
    expect(isNativeSignInCanceled(new Error('Failed to fetch'))).toBe(false);
    expect(isNativeSignInCanceled({ code: 403 })).toBe(false);
  });
});

describe('classifyGoogleTasksError e formatGoogleTasksError', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retorna null para cancelamento silencioso', () => {
    const err = new Error('User canceled');
    expect(classifyGoogleTasksError(err)).toBe('canceled');
    expect(formatGoogleTasksError(err)).toBeNull();
  });

  it('retorna mensagem de aparelho sem conta Google', () => {
    const err = new Error('No credentials available (Credential Manager 28433)');
    expect(classifyGoogleTasksError(err)).toBe('no_credentials');
    expect(formatGoogleTasksError(err)).toBe(NO_GOOGLE_ACCOUNTS_MESSAGE);
  });

  it('retorna mensagem de autorização necessária para consent_required', () => {
    const err: any = new Error('Consent required');
    err.code = 'consent_required';
    expect(classifyGoogleTasksError(err)).toBe('consent_required');
    expect(formatGoogleTasksError(err)).toBe(GOOGLE_TASKS_CONSENT_REQUIRED_MESSAGE);
  });

  it('retorna mensagem limpa para erro 403 / API desativada sem exibir JSON cru', () => {
    const rawErrorPayload = `Erro na API do Google Tasks (403): {
  "error": {
    "code": 403,
    "message": "Google Tasks API has not been used in project 423856759350 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/tasks.googleapis.com/overview?project=423856759350 then retry.",
    "status": "PERMISSION_DENIED",
    "details": [
      {
        "@type": "type.googleapis.com/google.rpc.ErrorInfo",
        "reason": "SERVICE_DISABLED",
        "domain": "googleapis.com"
      }
    ]
  }
}`;
    const err = new Error(rawErrorPayload);
    expect(classifyGoogleTasksError(err)).toBe('api_disabled');

    const formatted = formatGoogleTasksError(err);
    expect(formatted).toBe(GOOGLE_TASKS_API_DISABLED_MESSAGE);
    expect(formatted).not.toContain('{');
    expect(formatted).not.toContain('}');
    expect(formatted).not.toContain('423856759350');
  });

  it('retorna mensagem de permissão negada', () => {
    const err = new Error('OAuth error: access_denied - User refused permission');
    expect(classifyGoogleTasksError(err)).toBe('permission_denied');
    expect(formatGoogleTasksError(err)).toBe(GOOGLE_TASKS_PERMISSION_DENIED_MESSAGE);
  });

  it('retorna mensagem de falta de internet / rede', () => {
    const fetchErr = new TypeError('Failed to fetch');
    expect(classifyGoogleTasksError(fetchErr)).toBe('network');
    expect(formatGoogleTasksError(fetchErr)).toBe(GOOGLE_TASKS_NETWORK_ERROR_MESSAGE);

    const netErr = new Error('net::ERR_INTERNET_DISCONNECTED');
    expect(classifyGoogleTasksError(netErr)).toBe('network');
    expect(formatGoogleTasksError(netErr)).toBe(GOOGLE_TASKS_NETWORK_ERROR_MESSAGE);
  });

  it('retorna mensagem de sessão expirada para erro 401', () => {
    const err = new Error('Erro na API do Google Tasks (401): Sessão expirada.');
    expect(classifyGoogleTasksError(err)).toBe('session_expired');
    expect(formatGoogleTasksError(err)).toBe('Sessão do Google Tasks expirada. Reconecte sua conta.');
  });

  it('não confunde IDs ou números contendo 403/401 com status HTTP', () => {
    const e1 = new Error('Erro na API do Google Tasks (500): tarefa abc403xyz não encontrada');
    expect(classifyGoogleTasksError(e1)).toBe('generic');
    const e2 = new Error('Erro na API do Google Tasks (500): lista MTQwMzQwMQ-401 inválida');
    expect(classifyGoogleTasksError(e2)).toBe('generic');
    const e3 = new Error('Erro na API do Google Tasks (404): id 14031 não existe');
    expect(classifyGoogleTasksError(e3)).toBe('generic');
  });

  it('classifica por status numérico ou code estruturado do erro', () => {
    expect(classifyGoogleTasksError({ status: 403 })).toBe('forbidden');
    expect(formatGoogleTasksError({ status: 403 })).toBe(GOOGLE_TASKS_FORBIDDEN_MESSAGE);
    expect(classifyGoogleTasksError({ code: 401 })).toBe('session_expired');
    expect(classifyGoogleTasksError({ response: { status: 401 } })).toBe('session_expired');
  });

  it('classifica corpo real 403 SERVICE_DISABLED do Google Agenda como api_disabled', () => {
    const calendarDisabled = new Error(
      `Erro na API do Google Agenda (403): ${JSON.stringify({
        error: {
          code: 403,
          message:
            'Google Calendar API has not been used in project 423856759350 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=423856759350 then retry.',
          status: 'PERMISSION_DENIED',
          errors: [
            {
              message:
                'Google Calendar API has not been used in project 423856759350 before or it is disabled.',
              domain: 'usageLimits',
              reason: 'accessNotConfigured',
              extendedHelp: 'https://console.developers.google.com'
            }
          ],
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
              reason: 'SERVICE_DISABLED',
              domain: 'googleapis.com'
            }
          ]
        }
      })}`
    );

    expect(classifyGoogleTasksError(calendarDisabled)).toBe('api_disabled');
    expect(formatGoogleCalendarError(calendarDisabled)).toBe(GOOGLE_CALENDAR_API_DISABLED_MESSAGE);
  });

  it('classifica 403 por escopo insuficiente (ACCESS_TOKEN_SCOPE_INSUFFICIENT / insufficientPermissions) como permission_denied', () => {
    const scopeDetailsErr = new Error(
      `Erro na API do Google Agenda (403): ${JSON.stringify({
        error: {
          code: 403,
          message: 'Request had insufficient authentication scopes.',
          status: 'PERMISSION_DENIED',
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
              reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
              domain: 'googleapis.com'
            }
          ]
        }
      })}`
    );

    expect(classifyGoogleTasksError(scopeDetailsErr)).toBe('permission_denied');
    expect(formatGoogleCalendarError(scopeDetailsErr)).toBe(
      GOOGLE_CALENDAR_PERMISSION_DENIED_MESSAGE
    );

    const insufficientPermErr = new Error(
      `Erro na API do Google Tasks (403): ${JSON.stringify({
        error: {
          code: 403,
          message: 'Insufficient Permission',
          errors: [
            {
              domain: 'global',
              reason: 'insufficientPermissions',
              message: 'Insufficient Permission'
            }
          ]
        }
      })}`
    );

    expect(classifyGoogleTasksError(insufficientPermErr)).toBe('permission_denied');
    expect(formatGoogleTasksError(insufficientPermErr)).toBe(GOOGLE_TASKS_PERMISSION_DENIED_MESSAGE);
  });

  it('classifica 403/429 por rateLimitExceeded, userRateLimitExceeded e quotaExceeded como rate_limit', () => {
    for (const reason of ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded']) {
      const err = new Error(
        `Erro na API do Google Agenda (403): ${JSON.stringify({
          error: {
            code: 403,
            message: 'Quota exceeded',
            errors: [{ domain: 'usageLimits', reason, message: 'Quota exceeded' }]
          }
        })}`
      );
      expect(classifyGoogleTasksError(err)).toBe('rate_limit');
      expect(formatGoogleCalendarError(err)).toBe(GOOGLE_CALENDAR_RATE_LIMIT_MESSAGE);
      expect(formatGoogleTasksError(err)).toBe(GOOGLE_TASKS_RATE_LIMIT_MESSAGE);
    }

    const err429 = new Error(
      `Erro na API do Google Tasks (429): ${JSON.stringify({
        error: {
          code: 429,
          status: 'RESOURCE_EXHAUSTED',
          message: 'Rate limit exceeded'
        }
      })}`
    );
    expect(classifyGoogleTasksError(err429)).toBe('rate_limit');
  });

  it('classifica outro 403 (sem api_disabled/escopo/cota) como forbidden com mensagem genérica orientada', () => {
    const err = new Error(
      `Erro na API do Google Agenda (403): ${JSON.stringify({
        error: {
          code: 403,
          message: 'Forbidden',
          errors: [{ domain: 'global', reason: 'forbidden', message: 'Forbidden' }]
        }
      })}`
    );
    expect(classifyGoogleTasksError(err)).toBe('forbidden');
    expect(formatGoogleCalendarError(err)).toBe(GOOGLE_CALENDAR_FORBIDDEN_MESSAGE);
    expect(formatGoogleTasksError(err)).toBe(GOOGLE_TASKS_FORBIDDEN_MESSAGE);
    expect(formatGoogleCalendarError(err)).not.toMatch(/desativada/i);
  });

  it('retorna mensagem genérica para erros inesperados sem vazar JSON cru', () => {
    const err = new Error('Erro na API do Google Tasks (500): {"internalError": true, "trace": "..."}');
    expect(classifyGoogleTasksError(err)).toBe('generic');

    const formatted = formatGoogleTasksError(err);
    expect(formatted).toBe(GOOGLE_TASKS_GENERIC_ERROR_MESSAGE);
    expect(formatted).not.toContain('{');
    expect(formatted).not.toContain('trace');
  });
});
