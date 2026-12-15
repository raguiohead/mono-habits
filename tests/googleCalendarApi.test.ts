import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  listCalendars,
  listEvents,
  selectDefaultCalendarIds,
  sanitizeCalendarIds,
  getDayTimeBounds,
  MAX_CALENDAR_IDS
} from '@/lib/googleCalendarApi';
import * as authMod from '@/lib/googleTasksAuth';

describe('googleCalendarApi', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('listCalendars pagina resultados, ignora deletadas e prioriza summaryOverride', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              { id: 'primary-id', summary: 'Email', summaryOverride: 'Pessoal', primary: true, selected: true },
              { id: 'deleted-id', summary: 'Removida', deleted: true }
            ],
            nextPageToken: 'page-2'
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [{ id: 'work-id', summary: 'Trabalho', selected: false, description: 'Sprints' }]
          }),
          { status: 200 }
        )
      );

    const calendars = await listCalendars('cal-token');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(calendars).toEqual([
      { id: 'primary-id', summary: 'Pessoal', primary: true, selected: true },
      { id: 'work-id', summary: 'Trabalho', description: 'Sprints' }
    ]);
  });

  it('listEvents usa singleEvents=true, orderBy=startTime, ignora cancelados e diferencia dia inteiro', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          items: [
            {
              id: 'ev-allday',
              status: 'confirmed',
              summary: 'Feriado',
              start: { date: '2026-12-15' },
              end: { date: '2026-12-16' }
            },
            {
              id: 'ev-timed',
              status: 'confirmed',
              summary: 'Reunião',
              start: { dateTime: '2026-12-15T09:00:00-03:00' },
              end: { dateTime: '2026-12-15T10:00:00-03:00' }
            },
            {
              id: 'ev-untitled',
              status: 'confirmed',
              start: { dateTime: '2026-12-15T11:00:00-03:00' },
              end: { dateTime: '2026-12-15T11:30:00-03:00' }
            },
            {
              id: 'ev-cancelled',
              status: 'cancelled',
              summary: 'Cancelada',
              start: { dateTime: '2026-12-15T14:00:00-03:00' },
              end: { dateTime: '2026-12-15T15:00:00-03:00' }
            }
          ]
        }),
        { status: 200 }
      )
    );

    const events = await listEvents(
      'cal-token',
      'user@example.com',
      '2026-12-15T03:00:00.000Z',
      '2026-12-16T03:00:00.000Z'
    );

    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('singleEvents=true');
    expect(calledUrl).toContain('orderBy=startTime');
    expect(calledUrl).toContain(encodeURIComponent('user@example.com'));

    expect(events).toEqual([
      {
        id: 'ev-allday',
        summary: 'Feriado',
        start: '2026-12-15',
        end: '2026-12-16',
        allDay: true,
        calendarId: 'user@example.com'
      },
      {
        id: 'ev-timed',
        summary: 'Reunião',
        start: '2026-12-15T09:00:00-03:00',
        end: '2026-12-15T10:00:00-03:00',
        allDay: false,
        calendarId: 'user@example.com'
      },
      {
        id: 'ev-untitled',
        summary: '(Sem título)',
        start: '2026-12-15T11:00:00-03:00',
        end: '2026-12-15T11:30:00-03:00',
        allDay: false,
        calendarId: 'user@example.com'
      }
    ]);
  });

  it('limpa o token da agenda ao receber HTTP 401', async () => {
    const clearSpy = vi.spyOn(authMod, 'clearCalendarToken');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }));

    await expect(listCalendars('expired-token')).rejects.toThrow(/expirada/i);
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });

  it('selectDefaultCalendarIds escolhe agendas com selected: true ou cai na principal', () => {
    expect(
      selectDefaultCalendarIds([
        { id: 'a', summary: 'A', selected: true },
        { id: 'b', summary: 'B', selected: false },
        { id: 'c', summary: 'C', selected: true }
      ])
    ).toEqual(['a', 'c']);

    expect(
      selectDefaultCalendarIds([
        { id: 'a', summary: 'A' },
        { id: 'b', summary: 'B', primary: true }
      ])
    ).toEqual(['b']);
  });

  it('sanitizeCalendarIds remove duplicados, inválidos e limita a 20 itens', () => {
    const raw = ['  cal-1 ', '', null, 'cal-1', ...Array.from({ length: 25 }, (_, i) => `cal-${i + 2}`)];
    const clean = sanitizeCalendarIds(raw);
    expect(clean.length).toBe(MAX_CALENDAR_IDS);
    expect(clean[0]).toBe('cal-1');
    expect(new Set(clean).size).toBe(MAX_CALENDAR_IDS);
  });

  it('getDayTimeBounds retorna janela de 24h do dia local', () => {
    const { timeMin, timeMax } = getDayTimeBounds('2026-12-15');
    const diffHours = (new Date(timeMax).getTime() - new Date(timeMin).getTime()) / 3_600_000;
    expect(diffHours).toBeGreaterThanOrEqual(23);
    expect(diffHours).toBeLessThanOrEqual(25);
  });
});
