import { clearCalendarToken } from './googleTasksAuth';
import { parseDateKey } from './dateUtils';

export const MAX_CALENDAR_IDS = 20;

export interface GoogleCalendarSummary {
  id: string;
  summary: string;
  description?: string;
  primary?: boolean;
  selected?: boolean;
  accessRole?: string;
}

export interface GoogleCalendarEvent {
  id: string;
  summary: string;
  /** ISO 8601 datetime (evento com hora) ou YYYY-MM-DD (evento de dia inteiro) */
  start: string;
  /** ISO 8601 datetime (evento com hora) ou YYYY-MM-DD exclusivo (evento de dia inteiro) */
  end: string;
  allDay: boolean;
  calendarId: string;
}

const BASE_URL = 'https://www.googleapis.com/calendar/v3';

interface RawCalendarListItem {
  id?: string;
  summary?: string;
  summaryOverride?: string;
  description?: string;
  primary?: boolean;
  selected?: boolean;
  accessRole?: string;
  deleted?: boolean;
}

interface RawCalendarEventItem {
  id?: string;
  status?: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

async function calendarFetch(
  accessToken: string,
  endpoint: string,
  options: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers
  });

  if (response.status === 401) {
    clearCalendarToken();
    throw new Error('Sessão do Google Agenda expirada. Reconecte sua conta.');
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Erro na API do Google Agenda (${response.status}): ${errorText}`);
  }

  return response;
}

/**
 * Normaliza uma lista de IDs de agendas (strings não vazias, únicas, até 20 itens).
 */
export function sanitizeCalendarIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 256 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= MAX_CALENDAR_IDS) break;
  }
  return result;
}

/**
 * Escolhe o conjunto padrão de agendas ao conectar:
 * todas as agendas com `selected: true` no Google (até 20);
 * se nenhuma vier marcada, usa a principal ou a primeira disponível.
 */
export function selectDefaultCalendarIds(calendars: GoogleCalendarSummary[]): string[] {
  const selected = calendars.filter((c) => c.selected).map((c) => c.id);
  if (selected.length > 0) {
    return sanitizeCalendarIds(selected);
  }
  const primary = calendars.find((c) => c.primary);
  if (primary) return sanitizeCalendarIds([primary.id]);
  if (calendars.length > 0) return sanitizeCalendarIds([calendars[0].id]);
  return [];
}

/**
 * Normaliza lista de eventos lidos do cache local, descartando entradas malformadas.
 */
export function sanitizeCalendarEvents(raw: unknown): GoogleCalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  const result: GoogleCalendarEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      !r.id.trim() ||
      typeof r.start !== 'string' ||
      !r.start.trim() ||
      typeof r.end !== 'string' ||
      !r.end.trim() ||
      typeof r.calendarId !== 'string' ||
      !r.calendarId.trim()
    ) {
      continue;
    }
    const summary = typeof r.summary === 'string' && r.summary.trim() ? r.summary.trim() : '(Sem título)';
    result.push({
      id: r.id.trim(),
      summary,
      start: r.start.trim(),
      end: r.end.trim(),
      allDay: Boolean(r.allDay),
      calendarId: r.calendarId.trim()
    });
  }
  return result;
}

/**
 * Calcula os limites ISO [início do dia local, início do dia seguinte local] para consultar a API.
 */
export function getDayTimeBounds(dateKey: string): { timeMin: string; timeMax: string } {
  const d = parseDateKey(dateKey);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0);
  return {
    timeMin: start.toISOString(),
    timeMax: end.toISOString()
  };
}

/**
 * Lista todas as agendas visíveis na conta Google do usuário (`calendarList`).
 */
export async function listCalendars(token: string): Promise<GoogleCalendarSummary[]> {
  const all: GoogleCalendarSummary[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams();
    params.set('maxResults', '100');
    if (pageToken) params.set('pageToken', pageToken);

    const resp = await calendarFetch(token, `/users/me/calendarList?${params.toString()}`);
    const data = (await resp.json()) as {
      items?: RawCalendarListItem[];
      nextPageToken?: string;
    };

    for (const item of data.items || []) {
      if (!item.id || item.deleted) continue;
      const summary = (item.summaryOverride || item.summary || item.id).trim();
      all.push({
        id: item.id,
        summary,
        ...(item.description?.trim() ? { description: item.description.trim() } : {}),
        ...(item.primary ? { primary: true } : {}),
        ...(item.selected ? { selected: true } : {}),
        ...(item.accessRole ? { accessRole: item.accessRole } : {})
      });
    }

    pageToken = data.nextPageToken;
  } while (pageToken);

  return all;
}

/**
 * Lista eventos de uma agenda específica no intervalo [timeMin, timeMax]
 * com `singleEvents=true` e `orderBy=startTime`.
 */
export async function listEvents(
  token: string,
  calendarId: string,
  timeMin: string,
  timeMax: string
): Promise<GoogleCalendarEvent[]> {
  const all: GoogleCalendarEvent[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams();
    params.set('singleEvents', 'true');
    params.set('orderBy', 'startTime');
    params.set('timeMin', timeMin);
    params.set('timeMax', timeMax);
    params.set('maxResults', '250');
    if (pageToken) params.set('pageToken', pageToken);

    const resp = await calendarFetch(
      token,
      `/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`
    );
    const data = (await resp.json()) as {
      items?: RawCalendarEventItem[];
      nextPageToken?: string;
    };

    for (const item of data.items || []) {
      if (!item.id || item.status === 'cancelled') continue;
      const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);
      const start = isAllDay ? item.start?.date : item.start?.dateTime;
      const end = isAllDay ? item.end?.date || start : item.end?.dateTime || start;
      if (!start || !end) continue;

      const summary = item.summary && item.summary.trim() ? item.summary.trim() : '(Sem título)';
      all.push({
        id: item.id,
        summary,
        start,
        end,
        allDay: isAllDay,
        calendarId
      });
    }

    pageToken = data.nextPageToken;
  } while (pageToken);

  return all;
}
