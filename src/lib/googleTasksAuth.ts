import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  isNoCredentialsError,
  isNativeSignInCanceled,
  NO_GOOGLE_ACCOUNTS_MESSAGE
} from './firebase';

export { isNoCredentialsError, isNativeSignInCanceled, NO_GOOGLE_ACCOUNTS_MESSAGE };

export interface GoogleTasksAuthPlugin {
  authorize(options?: {
    interactive?: boolean;
    scopes?: string[];
  }): Promise<{ accessToken: string; grantedScopes?: string[] }>;
}

export const GoogleTasksAuth = registerPlugin<GoogleTasksAuthPlugin>('GoogleTasksAuth');

export const GOOGLE_TASKS_API_DISABLED_MESSAGE =
  'A API do Google Tasks está desativada no Google Cloud. Ative-a no console do projeto e tente de novo.';

export const GOOGLE_TASKS_PERMISSION_DENIED_MESSAGE =
  'Permissão para acessar o Google Tasks não concedida. Autorize o acesso para sincronizar suas tarefas.';

export const GOOGLE_TASKS_NETWORK_ERROR_MESSAGE =
  'Sem conexão com a internet. Verifique sua rede e tente de novo.';

export const GOOGLE_TASKS_GENERIC_ERROR_MESSAGE =
  'Não foi possível conectar ao Google Tasks. Tente novamente mais tarde.';

export const GOOGLE_TASKS_CONSENT_REQUIRED_MESSAGE =
  'Autorização necessária para sincronizar com o Google Tasks. Reconecte sua conta.';

export const GOOGLE_TASKS_RATE_LIMIT_MESSAGE =
  'Limite de requisições do Google Tasks atingido. Aguarde alguns instantes e tente de novo.';

export const GOOGLE_TASKS_FORBIDDEN_MESSAGE =
  'O Google recusou o acesso a esta lista de tarefas. Verifique as permissões da sua conta e reconecte.';

export type GoogleTasksErrorKind =
  | 'canceled'
  | 'no_credentials'
  | 'consent_required'
  | 'partial_consent'
  | 'api_disabled'
  | 'permission_denied'
  | 'rate_limit'
  | 'forbidden'
  | 'network'
  | 'session_expired'
  | 'generic';

function getErrorString(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) return `${error.name} ${error.message} ${(error as any).stack ?? ''}`;
  const e = error as Record<string, unknown>;
  return `${e.code ?? ''} ${e.message ?? ''} ${e.errorMessage ?? ''} ${e.error ?? ''} ${JSON.stringify(error)}`;
}

interface GoogleApiErrorInfo {
  code?: number;
  status?: string;
  message?: string;
  reasons: string[];
}

function extractGoogleErrorBody(error: unknown): GoogleApiErrorInfo {
  const empty: GoogleApiErrorInfo = { reasons: [] };
  if (!error) return empty;

  const parseFromObject = (obj: unknown): GoogleApiErrorInfo | null => {
    if (!obj || typeof obj !== 'object') return null;
    const root = obj as Record<string, unknown>;
    const errObj =
      root.error && typeof root.error === 'object' ? (root.error as Record<string, unknown>) : root;

    const hasGoogleShape =
      typeof errObj.status === 'string' ||
      Array.isArray(errObj.errors) ||
      Array.isArray(errObj.details) ||
      (typeof errObj.code === 'number' && typeof errObj.message === 'string');

    if (!hasGoogleShape) return null;

    const reasons: string[] = [];
    if (Array.isArray(errObj.errors)) {
      for (const item of errObj.errors) {
        if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).reason === 'string') {
          reasons.push((item as Record<string, unknown>).reason as string);
        }
      }
    }
    if (Array.isArray(errObj.details)) {
      for (const item of errObj.details) {
        if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).reason === 'string') {
          reasons.push((item as Record<string, unknown>).reason as string);
        }
      }
    }

    return {
      ...(typeof errObj.code === 'number' ? { code: errObj.code } : {}),
      ...(typeof errObj.status === 'string' ? { status: errObj.status } : {}),
      ...(typeof errObj.message === 'string' ? { message: errObj.message } : {}),
      reasons
    };
  };

  if (typeof error === 'object' && !(error instanceof Error)) {
    const direct = parseFromObject(error);
    if (direct) return direct;
  }

  const rawText =
    typeof error === 'string' ? error : error instanceof Error ? error.message : getErrorString(error);
  const start = rawText.indexOf('{');
  const end = rawText.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      const parsed = JSON.parse(rawText.slice(start, end + 1));
      const info = parseFromObject(parsed);
      if (info) return info;
    } catch {
      // Corpo não é JSON válido; cai para heurísticas de texto abaixo
    }
  }

  return empty;
}

/**
 * Extrai o status HTTP do erro: campos numéricos (`status`, `code`, `response.status`) ou o padrão
 * que o app grava na mensagem — "(403)" ou `"code": 403`. Não casa números soltos (IDs, datas).
 */
export function httpStatusOf(error: unknown): number | null {
  if (!error) return null;
  const isHttp = (n: unknown): n is number => typeof n === 'number' && n >= 100 && n <= 599;
  const e = error as { status?: unknown; code?: unknown; response?: { status?: unknown } };
  if (typeof error === 'object') {
    if (isHttp(e.status)) return e.status;
    if (isHttp(e.code)) return e.code;
    if (isHttp(e.response?.status)) return e.response.status;
  }
  const text = typeof error === 'string' ? error : error instanceof Error ? error.message : getErrorString(error);
  const m = text.match(/\(([1-5]\d\d)\)/) ?? text.match(/"code"\s*:\s*([1-5]\d\d)\b/);
  return m ? Number(m[1]) : null;
}

/**
 * Detecta se o erro indica necessidade de consentimento / autorização interativa.
 */
export function isConsentRequiredError(error: unknown): boolean {
  if (!error) return false;
  const code = (error as any)?.code;
  if (typeof code === 'string' && /consent_required/i.test(code)) return true;
  const text = getErrorString(error);
  return /consent_required|consent\s+required/i.test(text);
}

export function isPartialConsentError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return (error as { code?: unknown }).code === 'partial_consent';
}

/**
 * Classifica categoricamente a origem do erro do fluxo do Google Tasks.
 */
export function classifyGoogleTasksError(error: unknown): GoogleTasksErrorKind {
  if (isNativeSignInCanceled(error)) return 'canceled';
  if (isNoCredentialsError(error)) return 'no_credentials';
  if (isPartialConsentError(error)) return 'partial_consent';
  if (isConsentRequiredError(error)) return 'consent_required';

  const text = getErrorString(error);
  const body = extractGoogleErrorBody(error);
  const reasonsUpper = body.reasons.map((r) => r.toUpperCase());
  const statusUpper = body.status?.toUpperCase();
  const status = httpStatusOf(error) ?? (typeof body.code === 'number' ? body.code : null);

  // API desativada no Google Cloud (verificar antes de PERMISSION_DENIED genérico)
  if (
    reasonsUpper.includes('SERVICE_DISABLED') ||
    reasonsUpper.includes('ACCESSNOTCONFIGURED') ||
    /service_disabled|has not been used in project|is disabled|api desativada/i.test(
      `${body.message ?? ''} ${text}`
    )
  ) {
    return 'api_disabled';
  }

  // Escopo insuficiente ou permissão negada (antes de 403 genérico)
  if (
    reasonsUpper.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
    reasonsUpper.includes('INSUFFICIENTPERMISSIONS') ||
    /insufficient authentication scopes|insufficient\s*scope|access_token_scope_insufficient|insufficientpermissions|access_denied|permission_denied|permiss[aã]o negada|n[aã]o autorizado/i.test(
      `${body.message ?? ''} ${text}`
    )
  ) {
    return 'permission_denied';
  }

  // Limite de requisições / cota excedida (429 ou 403 com reason de rate limit/quota)
  if (
    status === 429 ||
    statusUpper === 'RESOURCE_EXHAUSTED' ||
    reasonsUpper.includes('RATELIMITEXCEEDED') ||
    reasonsUpper.includes('USERRATELIMITEXCEEDED') ||
    reasonsUpper.includes('QUOTAEXCEEDED') ||
    reasonsUpper.includes('RATE_LIMIT_EXCEEDED') ||
    reasonsUpper.includes('QUOTA_EXCEEDED') ||
    /ratelimitexceeded|userratelimitexceeded|quotaexceeded|resource_exhausted/i.test(
      `${body.message ?? ''} ${text}`
    )
  ) {
    return 'rate_limit';
  }

  // Outro 403 (agenda sem permissão, acesso recusado pelo Google etc.)
  if (status === 403) {
    return 'forbidden';
  }

  // Sem rede / offline
  if (
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    /failed to fetch|network\s*error|networkrequestfailed|offline|net::err|sem conex[aã]o|sem internet|econnrefused/i.test(
      text
    )
  ) {
    return 'network';
  }

  // 401 / Sessão expirada
  if (status === 401 || /expirad[ao]|invalid_grant/i.test(text)) {
    return 'session_expired';
  }

  return 'generic';
}

/**
 * Retorna mensagem em PT-BR para exibição ao usuário sem JSON cru.
 * Retorna `null` caso o erro seja cancelamento pelo usuário (ação silenciosa).
 */
export function formatGoogleTasksError(error: unknown): string | null {
  const kind = classifyGoogleTasksError(error);
  switch (kind) {
    case 'canceled':
      return null;
    case 'no_credentials':
      return NO_GOOGLE_ACCOUNTS_MESSAGE;
    case 'consent_required':
      return GOOGLE_TASKS_CONSENT_REQUIRED_MESSAGE;
    case 'api_disabled':
      return GOOGLE_TASKS_API_DISABLED_MESSAGE;
    case 'permission_denied':
      return GOOGLE_TASKS_PERMISSION_DENIED_MESSAGE;
    case 'rate_limit':
      return GOOGLE_TASKS_RATE_LIMIT_MESSAGE;
    case 'forbidden':
      return GOOGLE_TASKS_FORBIDDEN_MESSAGE;
    case 'network':
      return GOOGLE_TASKS_NETWORK_ERROR_MESSAGE;
    case 'session_expired':
      return 'Sessão do Google Tasks expirada. Reconecte sua conta.';
    case 'generic':
    default:
      return GOOGLE_TASKS_GENERIC_ERROR_MESSAGE;
  }
}

export const GOOGLE_CALENDAR_API_DISABLED_MESSAGE =
  'A API do Google Agenda está desativada no Google Cloud. Ative-a no console do projeto e tente de novo.';

export const GOOGLE_CALENDAR_PERMISSION_DENIED_MESSAGE =
  'Permissão para ler o Google Agenda não concedida. Autorize o acesso para exibir seus eventos.';

export const GOOGLE_CALENDAR_GENERIC_ERROR_MESSAGE =
  'Não foi possível conectar ao Google Agenda. Tente novamente mais tarde.';

export const GOOGLE_CALENDAR_CONSENT_REQUIRED_MESSAGE =
  'Autorização necessária para ler o Google Agenda. Reconecte sua conta.';

export const GOOGLE_CALENDAR_RATE_LIMIT_MESSAGE =
  'Limite de requisições do Google Agenda atingido. Aguarde alguns instantes e tente de novo.';

export const GOOGLE_CALENDAR_FORBIDDEN_MESSAGE =
  'O Google recusou o acesso a esta agenda. Verifique se sua conta tem permissão para visualizá-la.';

export const GOOGLE_CALENDAR_PARTIAL_LIST_MISSING_MESSAGE =
  'Faltou autorizar a lista de agendas do Google. Reconecte e marque as duas opções de leitura do Google Agenda.';

export const GOOGLE_CALENDAR_PARTIAL_EVENTS_MISSING_MESSAGE =
  'Faltou autorizar a leitura dos eventos do Google Agenda. Reconecte e marque as duas opções de leitura do Google Agenda.';

/**
 * Retorna mensagem em PT-BR para erros do Google Agenda sem JSON cru.
 * Retorna `null` caso o erro seja cancelamento pelo usuário (ação silenciosa).
 */
export function formatGoogleCalendarError(error: unknown): string | null {
  const kind = classifyGoogleTasksError(error);
  switch (kind) {
    case 'canceled':
      return null;
    case 'no_credentials':
      return NO_GOOGLE_ACCOUNTS_MESSAGE;
    case 'consent_required':
      return GOOGLE_CALENDAR_CONSENT_REQUIRED_MESSAGE;
    case 'partial_consent':
      return error instanceof Error && error.message
        ? error.message
        : GOOGLE_CALENDAR_PERMISSION_DENIED_MESSAGE;
    case 'api_disabled':
      return GOOGLE_CALENDAR_API_DISABLED_MESSAGE;
    case 'permission_denied':
      return GOOGLE_CALENDAR_PERMISSION_DENIED_MESSAGE;
    case 'rate_limit':
      return GOOGLE_CALENDAR_RATE_LIMIT_MESSAGE;
    case 'forbidden':
      return GOOGLE_CALENDAR_FORBIDDEN_MESSAGE;
    case 'network':
      return GOOGLE_TASKS_NETWORK_ERROR_MESSAGE;
    case 'session_expired':
      return 'Sessão do Google Agenda expirada. Reconecte sua conta.';
    case 'generic':
    default:
      return GOOGLE_CALENDAR_GENERIC_ERROR_MESSAGE;
  }
}

export const TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';
export const CALENDAR_LIST_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
export const CALENDAR_EVENTS_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.events.readonly';
export const CALENDAR_SCOPES = [
  CALENDAR_LIST_READONLY_SCOPE,
  CALENDAR_EVENTS_READONLY_SCOPE
] as const;
/** Escopo antigo mantido apenas para aceitar autorizações já concedidas como equivalentes */
export const CALENDAR_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

export interface CalendarScopeStatus {
  ok: boolean;
  calendarList: boolean;
  events: boolean;
  legacy: boolean;
}

/**
 * Avalia se os escopos concedidos cobrem listagem de agendas e leitura de eventos.
 * Aceita `calendar.readonly` (legado) como equivalente aos dois escopos estreitos.
 */
export function hasCalendarScopes(grantedScopes: string[]): CalendarScopeStatus {
  const set = new Set(normalizeScopes(grantedScopes));
  const legacy = set.has(CALENDAR_READONLY_SCOPE);
  const calendarList = legacy || set.has(CALENDAR_LIST_READONLY_SCOPE);
  const events = legacy || set.has(CALENDAR_EVENTS_READONLY_SCOPE);
  return {
    ok: calendarList && events,
    calendarList,
    events,
    legacy
  };
}

/**
 * Mensagem clara em PT-BR quando o usuário desmarca uma (ou ambas) caixas do Google Agenda.
 */
export function formatPartialCalendarConsentMessage(
  status: Pick<CalendarScopeStatus, 'calendarList' | 'events'>
): string {
  if (!status.calendarList && !status.events) {
    return GOOGLE_CALENDAR_PERMISSION_DENIED_MESSAGE;
  }
  if (!status.calendarList) {
    return GOOGLE_CALENDAR_PARTIAL_LIST_MISSING_MESSAGE;
  }
  return GOOGLE_CALENDAR_PARTIAL_EVENTS_MISSING_MESSAGE;
}

function isCalendarReadonlyRequest(scopes: string[]): boolean {
  const normalized = normalizeScopes(scopes);
  if (normalized.length === 0) return false;
  return normalized.every(
    (s) =>
      s === CALENDAR_LIST_READONLY_SCOPE ||
      s === CALENDAR_EVENTS_READONLY_SCOPE ||
      s === CALENDAR_READONLY_SCOPE
  );
}

function createPartialConsentError(status: CalendarScopeStatus): Error {
  const err = new Error(formatPartialCalendarConsentMessage(status)) as Error & { code: string };
  err.code = 'partial_consent';
  return err;
}

export const GOOGLE_WEB_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ||
  '423856759350-pgh3hnujmc75cg6maojd3p3f9oampnvi.apps.googleusercontent.com';

interface TokenCache {
  token: string;
  expiresAt: number; // epoch ms
}

/**
 * TOKENS DE ACESSO EXCLUSIVAMENTE EM MEMÓRIA, indexados pelo conjunto normalizado de escopos.
 * Conforme requisito de segurança, nunca são gravados no Firestore ou localStorage.
 */
const inMemoryTokens = new Map<string, TokenCache>();

type TokenChangeListener = () => void;
const tokenChangeListeners = new Set<TokenChangeListener>();

function notifyTokenChange(): void {
  tokenChangeListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // evita que um assinante quebre a notificação dos demais
    }
  });
}

/**
 * Assina mudanças no cache de tokens em memória (ex.: adquirido, limpo ou expirado por 401).
 */
export function subscribeGoogleTokenChanges(listener: TokenChangeListener): () => void {
  tokenChangeListeners.add(listener);
  return () => {
    tokenChangeListeners.delete(listener);
  };
}

/**
 * Retorna o timestamp de expiração (epoch ms) do token em memória para os escopos, ou null.
 */
export function getGoogleTokenExpiresAt(scopes: string[]): number | null {
  const key = getScopeKey(scopes);
  if (!key) return null;
  return inMemoryTokens.get(key)?.expiresAt ?? null;
}

export function getTasksTokenExpiresAt(): number | null {
  return getGoogleTokenExpiresAt([TASKS_SCOPE]);
}

function normalizeScopes(scopes: string[]): string[] {
  const unique = Array.from(new Set(scopes.map((s) => s.trim()).filter(Boolean)));
  unique.sort();
  return unique;
}

function getScopeKey(scopes: string[]): string {
  return normalizeScopes(scopes).join(' ');
}

function isOnlyTasksScope(scopes: string[]): boolean {
  return scopes.length === 1 && scopes[0] === TASKS_SCOPE;
}

function getValidCachedEntry(scopes: string[]): TokenCache | null {
  const key = getScopeKey(scopes);
  if (!key) return null;
  const cached = inMemoryTokens.get(key);
  if (cached && Date.now() < cached.expiresAt - 60_000) {
    return cached;
  }
  // Compatibilidade: quem já autorizou calendar.readonly cobre os dois escopos estreitos
  if (isCalendarReadonlyRequest(scopes)) {
    const legacyCached = inMemoryTokens.get(CALENDAR_READONLY_SCOPE);
    if (legacyCached && Date.now() < legacyCached.expiresAt - 60_000) {
      return legacyCached;
    }
  }
  return null;
}

/**
 * Retorna true se houver token válido em memória para o conjunto de escopos
 * (com margem de 60 segundos antes de expirar).
 */
export function hasValidGoogleToken(scopes: string[]): boolean {
  return getValidCachedEntry(scopes) !== null;
}

/**
 * Sync em background (sem gesto do usuário) só pode pedir token quando isso não abre UI:
 * no Android o plugin nativo obtém o token em silêncio; na web o GIS abriria um popup (bloqueado sem clique).
 */
export function canSyncGoogleInBackground(scopes: string[]): boolean {
  return Capacitor.isNativePlatform() || hasValidGoogleToken(scopes);
}

/**
 * Limpa o token em memória para um conjunto específico de escopos (ou todos se omitido).
 */
export function clearGoogleToken(scopes?: string[]): void {
  if (!scopes) {
    if (inMemoryTokens.size > 0) {
      inMemoryTokens.clear();
      notifyTokenChange();
    }
    return;
  }
  const key = getScopeKey(scopes);
  if (key && inMemoryTokens.delete(key)) {
    notifyTokenChange();
  }
}

export function canSyncInBackground(): boolean {
  return canSyncGoogleInBackground([TASKS_SCOPE]);
}

export function hasValidTasksToken(): boolean {
  return hasValidGoogleToken([TASKS_SCOPE]);
}

/**
 * Limpa o token em memória do Google Tasks (ao desconectar ou em caso de token inválido/revogado).
 */
export function clearTasksToken(): void {
  clearGoogleToken([TASKS_SCOPE]);
}

export function canSyncCalendarInBackground(): boolean {
  return Capacitor.isNativePlatform() || hasValidCalendarToken();
}

export function hasValidCalendarToken(): boolean {
  return hasValidGoogleToken([...CALENDAR_SCOPES]);
}

/**
 * Limpa o token em memória do Google Agenda (escopos estreitos e legado).
 */
export function clearCalendarToken(): void {
  const keys = [getScopeKey([...CALENDAR_SCOPES]), CALENDAR_READONLY_SCOPE];
  let removed = false;
  for (const key of keys) {
    if (key && inMemoryTokens.delete(key)) {
      removed = true;
    }
  }
  if (removed) {
    notifyTokenChange();
  }
}

/**
 * Carrega a biblioteca Google Identity Services na Web se ainda não estiver carregada.
 */
function loadGsiScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && (window as any).google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Falha ao carregar Google Identity Services.')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Falha ao carregar script do Google Identity Services.'));
    document.head.appendChild(script);
  });
}

/**
 * Solicita token de acesso na Web via Google Identity Services Token Client.
 */
async function getWebGoogleToken(
  scopes: string[],
  interactive = true,
  loginHint?: string
): Promise<string> {
  await loadGsiScript();
  const google = (window as any).google;
  if (!google?.accounts?.oauth2) {
    throw new Error('Google Identity Services indisponível.');
  }

  const key = getScopeKey(scopes);
  const cleanHint = loginHint?.trim() || undefined;

  return new Promise((resolve, reject) => {
    try {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_WEB_CLIENT_ID,
        scope: key,
        ...(cleanHint ? { hint: cleanHint } : {}),
        callback: (resp: {
          access_token?: string;
          expires_in?: number;
          scope?: string;
          error?: string;
        }) => {
          if (resp.error) {
            reject(new Error(`Erro OAuth Google: ${resp.error}`));
            return;
          }
          if (!resp.access_token) {
            reject(new Error('Token de acesso não retornado pelo Google.'));
            return;
          }
          let cacheKey = key;
          if (typeof resp.scope === 'string' && resp.scope.trim() && isCalendarReadonlyRequest(scopes)) {
            const granted = resp.scope.split(/\s+/).filter(Boolean);
            const status = hasCalendarScopes(granted);
            if (!status.ok) {
              reject(createPartialConsentError(status));
              return;
            }
            if (status.legacy) {
              cacheKey = CALENDAR_READONLY_SCOPE;
            }
          }
          const expiresInSeconds = Number(resp.expires_in) || 3600;
          inMemoryTokens.set(cacheKey, {
            token: resp.access_token,
            expiresAt: Date.now() + expiresInSeconds * 1000
          });
          notifyTokenChange();
          resolve(resp.access_token);
        },
        error_callback: (err: unknown) => {
          reject(err instanceof Error ? err : new Error('Falha na autenticação com o Google.'));
        }
      });

      // Se interactive = false, tenta silenciosamente (prompt "none"); se falhar o usuário deve clicar em conectar
      client.requestAccessToken({ prompt: interactive ? '' : 'none' });
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Solicita token de acesso no Android via plugin nativo GoogleTasksAuth.
 */
async function getNativeGoogleToken(scopes: string[], interactive = true): Promise<string> {
  const key = getScopeKey(scopes);
  try {
    const options = isOnlyTasksScope(scopes) ? { interactive } : { interactive, scopes };
    const result = await GoogleTasksAuth.authorize(options);
    const accessToken = result?.accessToken;
    if (!accessToken) {
      throw new Error(
        'O plugin nativo GoogleTasksAuth não retornou o accessToken para os escopos solicitados.'
      );
    }

    let cacheKey = key;
    if (Array.isArray(result?.grantedScopes) && isCalendarReadonlyRequest(scopes)) {
      const status = hasCalendarScopes(result.grantedScopes);
      if (!status.ok) {
        throw createPartialConsentError(status);
      }
      if (status.legacy) {
        cacheKey = CALENDAR_READONLY_SCOPE;
      }
    }

    // Token nativo dura em média 3600s
    inMemoryTokens.set(cacheKey, {
      token: accessToken,
      expiresAt: Date.now() + 3500 * 1000
    });
    notifyTokenChange();

    return accessToken;
  } catch (error: any) {
    console.error('[GoogleAuth Native]', error);
    if (isConsentRequiredError(error)) {
      const consentErr: any = new Error('Consent required');
      consentErr.code = 'consent_required';
      throw consentErr;
    }
    throw error;
  }
}

/**
 * Obtém token de acesso Google para o conjunto de escopos informado.
 * Reutiliza cache em memória isolado por conjunto de escopos quando ainda válido.
 */
export async function getGoogleToken(opts: {
  scopes: string[];
  interactive?: boolean;
  loginHint?: string;
}): Promise<string> {
  const normalized = normalizeScopes(opts.scopes);
  if (normalized.length === 0) {
    throw new Error('Informe ao menos um escopo OAuth do Google.');
  }

  const cached = getValidCachedEntry(normalized);
  if (cached) {
    return cached.token;
  }

  const interactive = opts.interactive ?? true;

  if (Capacitor.isNativePlatform()) {
    return await getNativeGoogleToken(normalized, interactive);
  }

  return await getWebGoogleToken(normalized, interactive, opts.loginHint);
}

/**
 * Obtém o token de acesso com escopo do Google Tasks.
 * Se já houver token válido em memória, reutiliza sem chamar a rede.
 */
export async function getTasksToken(opts?: {
  interactive?: boolean;
  loginHint?: string;
}): Promise<string> {
  return await getGoogleToken({
    scopes: [TASKS_SCOPE],
    interactive: opts?.interactive ?? true,
    loginHint: opts?.loginHint
  });
}

/**
 * Obtém o token de acesso somente leitura do Google Agenda.
 */
export async function getCalendarToken(opts?: {
  interactive?: boolean;
  loginHint?: string;
}): Promise<string> {
  return await getGoogleToken({
    scopes: [...CALENDAR_SCOPES],
    interactive: opts?.interactive ?? true,
    loginHint: opts?.loginHint
  });
}
