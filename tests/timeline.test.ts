import { describe, it, expect } from 'vitest';
import { buildTimeline, isHourLabelHiddenByNow } from '@/lib/timeline';
import { type GoogleCalendarEvent } from '@/lib/googleCalendarApi';
import { type Habit, type PomoTask } from '@/types/habit';

const DATE_KEY = '2026-12-15'; // Terça-feira (day 2)

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: 'h-1',
    title: 'Meditar',
    category: 'Mente',
    icon: 'brain',
    frequency: [0, 1, 2, 3, 4, 5, 6],
    createdAt: 1700000000000,
    ...overrides
  };
}

function makeTask(overrides: Partial<PomoTask> = {}): PomoTask {
  return {
    id: 't-1',
    title: 'Revisar PR',
    estimatedPomos: 2,
    done: false,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    order: 0,
    dueDate: DATE_KEY,
    ...overrides
  };
}

function localIso(dateKey: string, hhmm: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
}

describe('buildTimeline', () => {
  it('classifica eventos de dia inteiro, itens com hora e itens sem horário agrupados por período', () => {
    const events: GoogleCalendarEvent[] = [
      {
        id: 'ev-ad',
        summary: 'Feriado municipal',
        start: '2026-12-15',
        end: '2026-12-16',
        allDay: true,
        calendarId: 'primary'
      },
      {
        id: 'ev-other-day',
        summary: 'Outro dia',
        start: '2026-12-16',
        end: '2026-12-17',
        allDay: true,
        calendarId: 'primary'
      },
      {
        id: 'ev-meet',
        summary: 'Alinhamento',
        start: localIso(DATE_KEY, '09:00'),
        end: localIso(DATE_KEY, '10:00'),
        allDay: false,
        calendarId: 'primary'
      }
    ];

    const habits: Habit[] = [
      makeHabit({ id: 'h-timed', title: 'Meditar', reminderTime: '07:30', period: 'morning' }),
      makeHabit({ id: 'h-morning', title: 'Água', period: 'morning' }),
      makeHabit({ id: 'h-evening', title: 'Ler 10 páginas', period: 'evening' }),
      makeHabit({ id: 'h-archived', title: 'Arquivado', reminderTime: '08:00', archived: true }),
      makeHabit({ id: 'h-wrong-day', title: 'Só domingo', reminderTime: '08:00', frequency: [0] })
    ];

    const tasks: PomoTask[] = [
      makeTask({ id: 't-timed', title: 'Revisar PR', dueTime: '11:00', estimatedPomos: 2 }),
      makeTask({ id: 't-fallback', title: 'Tarefa curta', dueTime: '13:00', estimatedPomos: 0 }),
      makeTask({ id: 't-untimed', title: 'Enviar relatório', dueDate: DATE_KEY }),
      makeTask({ id: 't-deleted', title: 'Apagada', dueTime: '14:00', deleted: true }),
      makeTask({ id: 't-tomorrow', title: 'Amanhã', dueDate: '2026-12-16', dueTime: '09:00' })
    ];

    const result = buildTimeline({
      date: DATE_KEY,
      events,
      habits,
      logs: { [DATE_KEY]: ['h-timed'] },
      tasks,
      discreet: false
    });

    // Dia inteiro
    expect(result.allDay).toHaveLength(1);
    expect(result.allDay[0].title).toBe('Feriado municipal');

    // Itens com horário: hábito 07:30 (30m), evento 09:00-10:00, tarefa 11:00 (2×25=50m), tarefa 13:00 (fallback 30m)
    expect(result.timed.map((i) => i.id)).toEqual([
      'habit:h-timed',
      'event:primary:ev-meet',
      'task:t-timed',
      'task:t-fallback'
    ]);

    const habitItem = result.timed[0];
    expect(habitItem.startMinutes).toBe(7 * 60 + 30);
    expect(habitItem.endMinutes).toBe(8 * 60);
    expect(habitItem.done).toBe(true);

    const taskTimed = result.timed[2];
    expect(taskTimed.startMinutes).toBe(11 * 60);
    expect(taskTimed.endMinutes).toBe(11 * 60 + 50);

    const taskFallback = result.timed[3];
    expect(taskFallback.endMinutes - taskFallback.startMinutes).toBe(30);

    // Sem horário agrupado na ordem dos períodos + tarefa sem hora em 'any'
    expect(result.untimed.map((s) => s.period)).toEqual(['morning', 'evening', 'any']);
    expect(result.untimed[0].items.map((i) => i.id)).toEqual(['habit:h-morning']);
    expect(result.untimed[1].items.map((i) => i.id)).toEqual(['habit:h-evening']);
    expect(result.untimed[2].items.map((i) => i.id)).toEqual(['task:t-untimed']);
  });

  it('calcula colunas de sobreposição (2, 3 e limita no máximo a 3 colunas)', () => {
    const events: GoogleCalendarEvent[] = [
      {
        id: 'e1',
        summary: 'Reunião 1',
        start: localIso(DATE_KEY, '09:00'),
        end: localIso(DATE_KEY, '10:00'),
        allDay: false,
        calendarId: 'c1'
      },
      {
        id: 'e2',
        summary: 'Reunião 2',
        start: localIso(DATE_KEY, '09:15'),
        end: localIso(DATE_KEY, '10:15'),
        allDay: false,
        calendarId: 'c1'
      },
      {
        id: 'e3',
        summary: 'Reunião 3',
        start: localIso(DATE_KEY, '09:30'),
        end: localIso(DATE_KEY, '10:30'),
        allDay: false,
        calendarId: 'c1'
      },
      {
        id: 'e4',
        summary: 'Reunião 4 (4ª sobreposta)',
        start: localIso(DATE_KEY, '09:45'),
        end: localIso(DATE_KEY, '10:45'),
        allDay: false,
        calendarId: 'c1'
      },
      {
        id: 'e-solo',
        summary: 'Sem conflito',
        start: localIso(DATE_KEY, '14:00'),
        end: localIso(DATE_KEY, '15:00'),
        allDay: false,
        calendarId: 'c1'
      }
    ];

    const result = buildTimeline({
      date: DATE_KEY,
      events,
      habits: [],
      logs: {},
      tasks: [],
      discreet: false
    });

    const overlapping = result.timed.filter((i) => i.startMinutes < 11 * 60);
    expect(overlapping).toHaveLength(4);
    for (const item of overlapping) {
      expect(item.columns).toBe(3);
      expect(item.column).toBeGreaterThanOrEqual(0);
      expect(item.column).toBeLessThanOrEqual(2);
    }
    // As 3 primeiras ocupam colunas distintas 0, 1 e 2
    expect(new Set(overlapping.slice(0, 3).map((i) => i.column))).toEqual(new Set([0, 1, 2]));

    // Item isolado ocupa 1 coluna inteira
    const solo = result.timed.find((i) => i.id === 'event:c1:e-solo')!;
    expect(solo.columns).toBe(1);
    expect(solo.column).toBe(0);
  });

  it('eventos de dia inteiro multi-dia respeitam fim exclusivo do Google Calendar', () => {
    const multiDay: GoogleCalendarEvent = {
      id: 'ev-trip',
      summary: 'Viagem',
      start: '2026-12-14',
      end: '2026-12-16', // cobre 14 e 15, não cobre 16
      allDay: true,
      calendarId: 'primary'
    };

    const day14 = buildTimeline({ date: '2026-12-14', events: [multiDay], habits: [], logs: {}, tasks: [], discreet: false });
    const day15 = buildTimeline({ date: '2026-12-15', events: [multiDay], habits: [], logs: {}, tasks: [], discreet: false });
    const day16 = buildTimeline({ date: '2026-12-16', events: [multiDay], habits: [], logs: {}, tasks: [], discreet: false });

    expect(day14.allDay).toHaveLength(1);
    expect(day15.allDay).toHaveLength(1);
    expect(day16.allDay).toHaveLength(0);
  });

  it('Modo Discreto e hábito oculto (hideTitle) escondem títulos de eventos, hábitos e tarefas', () => {
    const events: GoogleCalendarEvent[] = [
      {
        id: 'ev-ad',
        summary: 'Consulta confidencial',
        start: DATE_KEY,
        end: '2026-12-16',
        allDay: true,
        calendarId: 'primary'
      },
      {
        id: 'ev-t',
        summary: 'Terapia',
        start: localIso(DATE_KEY, '10:00'),
        end: localIso(DATE_KEY, '11:00'),
        allDay: false,
        calendarId: 'primary'
      }
    ];

    const habits: Habit[] = [
      makeHabit({ id: 'h-secret', title: 'Hábito secreto', hideTitle: true, reminderTime: '08:00', icon: 'heart' }),
      makeHabit({ id: 'h-normal', title: 'Beber água', hideTitle: false, reminderTime: '09:00', icon: 'droplets' }),
      makeHabit({ id: 'h-untimed-secret', title: 'Diário pessoal', hideTitle: true, period: 'evening', icon: 'book' })
    ];

    const tasks: PomoTask[] = [
      makeTask({ id: 't-secret', title: 'Pagar exame', dueTime: '15:00' })
    ];

    // 1. Sem modo discreto global: só hábitos com hideTitle ficam ocultos (só ícone, título vazio)
    const normal = buildTimeline({
      date: DATE_KEY,
      events,
      habits,
      logs: {},
      tasks,
      discreet: false
    });

    expect(normal.allDay[0].title).toBe('Consulta confidencial');
    expect(normal.timed.find((i) => i.id === 'event:primary:ev-t')?.title).toBe('Terapia');
    const secretHabit = normal.timed.find((i) => i.id === 'habit:h-secret')!;
    expect(secretHabit.hidden).toBe(true);
    expect(secretHabit.title).toBe('');
    expect(secretHabit.icon).toBe('heart');
    const normalHabit = normal.timed.find((i) => i.id === 'habit:h-normal')!;
    expect(normalHabit.hidden).toBe(false);
    expect(normalHabit.title).toBe('Beber água');
    expect(normal.untimed[0].items[0].hidden).toBe(true);
    expect(normal.untimed[0].items[0].title).toBe('');

    // 2. Com Modo Discreto global: eventos viram "Evento", todos os hábitos ficam só ícone, tarefas mascaradas
    const discreetRes = buildTimeline({
      date: DATE_KEY,
      events,
      habits,
      logs: {},
      tasks,
      discreet: true
    });

    expect(discreetRes.allDay[0].title).toBe('Evento');
    expect(discreetRes.allDay[0].hidden).toBe(true);
    expect(discreetRes.timed.find((i) => i.id === 'event:primary:ev-t')?.title).toBe('Evento');
    expect(discreetRes.timed.find((i) => i.id === 'habit:h-normal')?.title).toBe('');
    expect(discreetRes.timed.find((i) => i.id === 'habit:h-normal')?.hidden).toBe(true);
    expect(discreetRes.timed.find((i) => i.id === 'task:t-secret')?.title).toBe('••••• (Tarefa)');
    expect(discreetRes.timed.find((i) => i.id === 'task:t-secret')?.hidden).toBe(true);
  });

  it('hábitos Evitar na visão Dia refletem estado limpo/escorregou e contagem consistente (B4b)', () => {
    const today = new Date(2026, 11, 15, 12); // 2026-12-15
    const avoidHabit = makeHabit({
      id: 'h-avoid',
      title: 'Sem açúcar',
      kind: 'avoid',
      period: 'any',
      createdAt: new Date(2026, 11, 1).getTime()
    });

    const cleanRes = buildTimeline({
      date: DATE_KEY,
      events: [],
      habits: [avoidHabit],
      logs: {},
      slips: {},
      today,
      tasks: [],
      discreet: false
    });
    expect(cleanRes.untimed).toHaveLength(1);
    expect(cleanRes.untimed[0].items[0]).toMatchObject({
      id: 'habit:h-avoid',
      done: true,
      avoidStatus: 'in-progress'
    });

    const slippedRes = buildTimeline({
      date: DATE_KEY,
      events: [],
      habits: [avoidHabit],
      logs: {},
      slips: { [DATE_KEY]: ['h-avoid'] },
      today,
      tasks: [],
      discreet: false
    });
    expect(slippedRes.untimed[0].items[0]).toMatchObject({
      id: 'habit:h-avoid',
      done: false,
      avoidStatus: 'slipped'
    });

    const futureRes = buildTimeline({
      date: '2026-12-16',
      events: [],
      habits: [avoidHabit],
      logs: {},
      slips: {},
      today,
      tasks: [],
      discreet: false
    });
    expect(futureRes.untimed[0].items[0]).toMatchObject({
      id: 'habit:h-avoid',
      done: false,
      avoidStatus: 'future'
    });
  });

  it('oculta o rótulo da hora cheia quando o horário atual está próximo (~±16 min) (B5)', () => {
    // 18:05 colide com 18:00, mas não com 17:00 nem 19:00
    const at1805 = 18 * 60 + 5;
    expect(isHourLabelHiddenByNow(18, at1805, true)).toBe(true);
    expect(isHourLabelHiddenByNow(17, at1805, true)).toBe(false);
    expect(isHourLabelHiddenByNow(19, at1805, true)).toBe(false);

    // 17:45 colide com 18:00 (-15 min), mas não com 17:00
    const at1745 = 17 * 60 + 45;
    expect(isHourLabelHiddenByNow(18, at1745, true)).toBe(true);
    expect(isHourLabelHiddenByNow(17, at1745, true)).toBe(false);

    // 18:30 não colide com nenhuma hora cheia
    const at1830 = 18 * 60 + 30;
    expect(isHourLabelHiddenByNow(18, at1830, true)).toBe(false);
    expect(isHourLabelHiddenByNow(19, at1830, true)).toBe(false);

    // Quando a linha do "agora" não está visível (outro dia), nunca oculta
    expect(isHourLabelHiddenByNow(18, at1805, false)).toBe(false);
  });
});
