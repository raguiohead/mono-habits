import React, { useEffect, useMemo } from 'react';
import { Check, RefreshCw, AlertCircle, Calendar as CalendarIcon, ShieldCheck, ShieldOff, Minus, Plus } from 'lucide-react';
import { useHabits } from '@/context/HabitsContext';
import { useTasks } from '@/context/TasksContext';
import { useCalendar } from '@/context/CalendarContext';
import { useDiscreet } from '@/context/SettingsContext';
import { HabitIcon } from './HabitIcon';
import { toDateKey } from '@/lib/dateUtils';
import { canSlipOn, isAvoid, type AvoidDayStatus } from '@/lib/avoid';
import { amountLabel, getAmountStep, getProgress, normalizeAmountGoal } from '@/lib/amountGoals';
import { HIDDEN_TITLE } from '@/lib/discreet';
import { PERIOD_LABEL } from '@/lib/periods';
import {
  TIMELINE_START_HOUR,
  TIMELINE_END_HOUR,
  buildTimeline,
  formatMinutesToHHMM,
  isHourLabelHiddenByNow,
  type TimelineTimedItem,
  type TimelineUntimedItem
} from '@/lib/timeline';

interface DayTimelineProps {
  selectedDateKey: string;
  now: Date;
  onOpenHabitDetail: (habitId: string) => void;
  /** Oculta a lista "Sem horário" quando hábitos e tarefas já aparecem em colunas próprias no desktop */
  hideUntimed?: boolean;
}

const HOUR_HEIGHT_PX = 64;
const MIN_BLOCK_HEIGHT_PX = 48;
const GUTTER_LEFT_PX = 48;

const KIND_TAG: Record<TimelineTimedItem['kind'], string> = {
  event: 'AGENDA',
  habit: 'HÁBITO',
  task: 'TAREFA'
};

function avoidStatusLabel(status: AvoidDayStatus | undefined, isToday: boolean): string {
  if (status === 'slipped') return isToday ? 'Escorregou hoje' : 'Escorregou neste dia';
  if (status === 'in-progress') return 'Limpo · hoje em andamento';
  if (status === 'clean') return 'Dia limpo';
  if (status === 'future') return 'Ainda não aconteceu';
  return 'Fora da agenda';
}

export const DayTimeline: React.FC<DayTimelineProps> = ({
  selectedDateKey,
  now,
  onOpenHabitDetail,
  hideUntimed = false
}) => {
  const { activeHabits, logs, progress, slips, toggleHabitCompletion, incrementAmount, markSlip, undoSlip } = useHabits();
  const { tasks, toggleTaskDone } = useTasks();
  const {
    enabled: calendarEnabled,
    calendarIds,
    cacheRevision,
    isLoadingEvents,
    error: calendarError,
    needsAuth,
    getEventsForDate,
    fetchEventsForDate
  } = useCalendar();
  const { active: discreet } = useDiscreet();

  const calendarIdsKey = calendarIds.join('|');

  // Busca eventos do Google Agenda quando a integração está ativa, o dia selecionado muda ou a seleção/cache é invalidado
  useEffect(() => {
    if (!calendarEnabled) return;
    void fetchEventsForDate(selectedDateKey, { interactive: false });
  }, [calendarEnabled, selectedDateKey, calendarIdsKey, cacheRevision, fetchEventsForDate]);

  const events = useMemo(
    () => getEventsForDate(selectedDateKey),
    [getEventsForDate, selectedDateKey]
  );

  const timeline = useMemo(
    () =>
      buildTimeline({
        date: selectedDateKey,
        events,
        habits: activeHabits,
        logs,
        slips,
        today: now,
        tasks,
        discreet
      }),
    [selectedDateKey, events, activeHabits, logs, slips, now, tasks, discreet]
  );

  const startHour = useMemo(() => {
    let minHour = TIMELINE_START_HOUR;
    for (const item of timeline.timed) {
      const h = Math.floor(item.startMinutes / 60);
      if (h < minHour) minHour = Math.max(0, h);
    }
    return minHour;
  }, [timeline.timed]);

  const hours = useMemo(() => {
    const list: number[] = [];
    for (let h = startHour; h <= TIMELINE_END_HOUR; h++) {
      list.push(h);
    }
    return list;
  }, [startHour]);

  const gridHeightPx = (TIMELINE_END_HOUR - startHour) * HOUR_HEIGHT_PX;
  const startMinutesOffset = startHour * 60;

  const isToday = selectedDateKey === toDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const showNowLine =
    isToday && nowMinutes >= startMinutesOffset && nowMinutes <= TIMELINE_END_HOUR * 60;
  const nowTopPx = ((nowMinutes - startMinutesOffset) / 60) * HOUR_HEIGHT_PX;

  const handleToggleTimed = (item: TimelineTimedItem) => {
    if (item.kind === 'habit' && item.habit) {
      toggleHabitCompletion(item.habit.id, selectedDateKey);
    } else if (item.kind === 'task' && item.task) {
      void toggleTaskDone(item.task.id);
    }
  };

  const handleToggleUntimed = (item: TimelineUntimedItem) => {
    if (item.kind === 'habit' && item.habit) {
      toggleHabitCompletion(item.habit.id, selectedDateKey);
    } else if (item.kind === 'task' && item.task) {
      void toggleTaskDone(item.task.id);
    }
  };

  const renderTimedBlock = (item: TimelineTimedItem) => {
    const rawTopPx = ((item.startMinutes - startMinutesOffset) / 60) * HOUR_HEIGHT_PX;
    const rawHeightPx = ((item.endMinutes - item.startMinutes) / 60) * HOUR_HEIGHT_PX;
    const heightPx = Math.max(MIN_BLOCK_HEIGHT_PX, rawHeightPx);
    const maxTopPx = Math.max(0, gridHeightPx - heightPx);
    const topPx = Math.max(0, Math.min(rawTopPx, maxTopPx));

    const widthPct = 100 / item.columns;
    const leftPct = item.column * widthPct;

    if (item.kind === 'event') {
      return (
        <div
          key={item.id}
          data-testid="timeline-block-event"
          style={{
            top: `${topPx}px`,
            height: `${heightPx}px`,
            left: `calc(${GUTTER_LEFT_PX}px + (100% - ${GUTTER_LEFT_PX}px) * ${leftPct / 100})`,
            width: `calc((100% - ${GUTTER_LEFT_PX}px) * ${widthPct / 100})`
          }}
          className="absolute p-0.5 z-10"
        >
          <div className="h-full w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-[#FAFAFA] dark:bg-[#09090B] px-2.5 py-2 flex items-start gap-2 overflow-hidden">
            <span
              aria-hidden="true"
              className="w-0.5 self-stretch rounded-full bg-zinc-500 dark:bg-zinc-400 shrink-0"
            />
            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              <p className="text-xs font-medium tracking-tight text-zinc-950 dark:text-zinc-50 truncate leading-snug">
                {item.title}
              </p>
              <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400 whitespace-nowrap overflow-hidden">
                <span className="truncate">{item.timeLabel}</span>
                <span className="uppercase tracking-wider opacity-75 shrink-0">
                  {KIND_TAG.event}
                </span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    const accessibleName =
      item.kind === 'habit'
        ? item.hidden
          ? 'Hábito oculto'
          : item.title
        : item.hidden
          ? 'Tarefa oculta'
          : item.title;

    const isAvoidItem = item.kind === 'habit' && Boolean(item.habit && isAvoid(item.habit));
    const slipped = isAvoidItem && item.avoidStatus === 'slipped';
    const cleanAvoid = isAvoidItem && (item.avoidStatus === 'in-progress' || item.avoidStatus === 'clean');
    const struck = !isAvoidItem && item.done;

    return (
      <div
        key={item.id}
        data-testid={`timeline-block-${item.kind}`}
        style={{
          top: `${topPx}px`,
          height: `${heightPx}px`,
          left: `calc(${GUTTER_LEFT_PX}px + (100% - ${GUTTER_LEFT_PX}px) * ${leftPct / 100})`,
          width: `calc((100% - ${GUTTER_LEFT_PX}px) * ${widthPct / 100})`
        }}
        className="absolute p-0.5 z-20"
      >
        <div
          className={`h-full w-full rounded-xl border px-2.5 py-1.5 flex items-start gap-2 overflow-hidden transition-colors ${
            slipped ? '!border-dashed ' : ''
          }${
            struck
              ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800/80'
              : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs'
          }`}
        >
          {isAvoidItem ? (
            <div
              role="img"
              aria-label={avoidStatusLabel(item.avoidStatus, isToday)}
              className={`mt-0.5 w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${
                slipped
                  ? 'border-dashed border-zinc-400 dark:border-zinc-600 text-zinc-400 dark:text-zinc-500'
                  : cleanAvoid
                    ? 'border-zinc-950 dark:border-zinc-50 text-zinc-950 dark:text-zinc-50'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-300 dark:text-zinc-600'
              }`}
            >
              {slipped ? <ShieldOff className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            </div>
          ) : (
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              aria-label={`${item.done ? 'Desmarcar' : 'Marcar'} ${accessibleName}`}
              onClick={() => handleToggleTimed(item)}
              className={`relative mt-0.5 w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors before:absolute before:-inset-2.5 before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
                item.done
                  ? 'bg-zinc-950 border-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:border-zinc-50 dark:text-zinc-950'
                  : 'bg-[#FAFAFA] dark:bg-[#09090B] border-zinc-300 dark:border-zinc-600 hover:border-zinc-950 dark:hover:border-zinc-50'
              }`}
            >
              {item.done && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
            </button>
          )}

          {item.kind === 'habit' && item.habit ? (
            <button
              type="button"
              onClick={() => onOpenHabitDetail(item.habit!.id)}
              aria-label={`Ver detalhes de ${item.hidden ? 'hábito oculto' : item.title}`}
              className="min-w-0 flex-1 flex flex-col gap-0.5 text-left cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
            >
              {item.hidden ? (
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 shrink-0 ${
                      item.done ? 'text-zinc-400 dark:text-zinc-500' : 'text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    <HabitIcon iconKey={item.icon || 'target'} className="w-3 h-3" />
                  </span>
                  <span
                    aria-hidden="true"
                    className={`font-mono tracking-widest text-[11px] opacity-60 truncate ${
                      item.done ? 'line-through text-zinc-400 dark:text-zinc-500' : 'text-zinc-950 dark:text-zinc-50'
                    }`}
                  >
                    {HIDDEN_TITLE}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 min-w-0">
                  {item.icon && (
                    <HabitIcon
                      iconKey={item.icon}
                      className={`w-3.5 h-3.5 shrink-0 ${
                        item.done
                          ? 'text-zinc-400 dark:text-zinc-500'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    />
                  )}
                  <p
                    className={`text-xs font-medium tracking-tight truncate leading-snug ${
                      item.done
                        ? 'line-through text-zinc-400 dark:text-zinc-500'
                        : 'text-zinc-950 dark:text-zinc-50'
                    }`}
                  >
                    {item.title}
                  </p>
                </div>
              )}

              <div
                className={`flex items-center gap-1.5 text-[10px] font-mono tabular-nums whitespace-nowrap overflow-hidden ${
                  item.done
                    ? 'text-zinc-400 dark:text-zinc-500'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <span className="truncate">{item.timeLabel}</span>
                <span className="uppercase tracking-wider opacity-75 shrink-0">
                  {KIND_TAG[item.kind]}
                </span>
              </div>
            </button>
          ) : (
            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <p
                  className={`text-xs font-medium tracking-tight truncate leading-snug ${
                    item.done
                      ? 'line-through text-zinc-400 dark:text-zinc-500'
                      : 'text-zinc-950 dark:text-zinc-50'
                  }`}
                >
                  {item.title}
                </p>
              </div>

              <div
                className={`flex items-center gap-1.5 text-[10px] font-mono tabular-nums whitespace-nowrap overflow-hidden ${
                  item.done
                    ? 'text-zinc-400 dark:text-zinc-500'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                <span className="truncate">{item.timeLabel}</span>
                <span className="uppercase tracking-wider opacity-75 shrink-0">
                  {KIND_TAG[item.kind]}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4" data-testid="day-timeline">
      {/* Aviso discreto de status/erro da agenda quando conectada */}
      {calendarEnabled && (calendarError || needsAuth || isLoadingEvents) && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            {calendarError ? (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
            ) : (
              <CalendarIcon className="w-4 h-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
            )}
            <span
              className={`truncate ${
                calendarError
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-zinc-600 dark:text-zinc-400 font-mono text-[11px]'
              }`}
            >
              {calendarError
                ? calendarError
                : isLoadingEvents
                  ? 'Atualizando Google Agenda…'
                  : 'Toque para carregar eventos do Google Agenda.'}
            </span>
          </div>
          {!isLoadingEvents && (calendarError || needsAuth) && (
            <button
              type="button"
              onClick={() => void fetchEventsForDate(selectedDateKey, { interactive: true, force: true })}
              className="min-h-[44px] px-3 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-medium shrink-0 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Atualizar</span>
            </button>
          )}
        </div>
      )}

      {/* Faixa de eventos de dia inteiro */}
      {timeline.allDay.length > 0 && (
        <section
          aria-label="Eventos de dia inteiro"
          data-testid="timeline-allday"
          className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 space-y-2"
        >
          <h3 className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            Dia inteiro
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {timeline.allDay.map((ev) => (
              <span
                key={ev.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-[#FAFAFA] dark:bg-[#09090B] text-xs font-medium text-zinc-950 dark:text-zinc-50"
              >
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-zinc-500 dark:bg-zinc-400 shrink-0"
                />
                <span className="truncate max-w-[260px]">{ev.title}</span>
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Grade horária 06:00 a 24:00 */}
      <section
        aria-label="Linha do tempo do dia"
        className="p-3 sm:p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40"
      >
        {timeline.timed.length === 0 && (
          <p className="text-[11px] text-zinc-600 dark:text-zinc-400 pb-3 mb-2 border-b border-zinc-200/70 dark:border-zinc-800 leading-relaxed">
            Sem itens com horário neste dia. Defina um lembrete em um hábito, um horário em uma tarefa ou conecte o Google Agenda em Configurações &gt; Integrações.
          </p>
        )}

        <div className="lg:max-h-[640px] xl:max-h-[700px] lg:overflow-y-auto lg:pr-1">
          <div className="relative" style={{ height: `${gridHeightPx + 16}px` }}>
            {/* Marcadores de hora (TimelineHour) */}
            {hours.map((hour) => {
              const topPx = (hour - startHour) * HOUR_HEIGHT_PX;
              const label = `${String(hour).padStart(2, '0')}:00`;
              const collidesWithNow = isHourLabelHiddenByNow(hour, nowMinutes, showNowLine);
              return (
                <div
                  key={hour}
                  style={{ top: `${topPx}px` }}
                  className="absolute inset-x-0 flex items-center gap-2 pointer-events-none"
                >
                  <span
                    aria-hidden={collidesWithNow || undefined}
                    className={`w-10 shrink-0 text-right text-[10px] font-mono tabular-nums tracking-wider text-zinc-500 dark:text-zinc-400 -mt-0.5 transition-opacity ${
                      collidesWithNow ? 'opacity-0' : ''
                    }`}
                  >
                    {label}
                  </span>
                  <span className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                </div>
              );
            })}

            {/* Linha do "agora" (somente no dia de hoje) */}
            {showNowLine && (
              <div
                data-testid="timeline-now-line"
                style={{ top: `${nowTopPx}px` }}
                className="absolute inset-x-0 flex items-center gap-1.5 z-30 pointer-events-none -translate-y-1/2"
              >
                <span className="w-10 shrink-0 text-right text-[10px] font-mono font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                  {formatMinutesToHHMM(nowMinutes)}
                </span>
                <span className="w-2 h-2 rounded-full bg-zinc-950 dark:bg-zinc-50 shrink-0 -ml-0.5" />
                <span className="flex-1 h-0.5 bg-zinc-950 dark:bg-zinc-50" />
              </div>
            )}

            {/* Blocos com horário (TimelineBlock) */}
            {timeline.timed.map(renderTimedBlock)}
          </div>
        </div>
      </section>

      {/* Sem horário (agrupado por período) */}
      {!hideUntimed && timeline.untimed.length > 0 && (
        <section
          aria-label="Sem horário"
          data-testid="timeline-untimed"
          className="space-y-4 pt-1"
        >
          <h3 className="text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 px-1">
            Sem horário
          </h3>

          {timeline.untimed.map((section) => (
            <div key={section.period} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {PERIOD_LABEL[section.period]}
                </h4>
                <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {section.items.filter((i) => i.done).length}/{section.items.length}
                </span>
              </div>

              <div className="space-y-2">
                {section.items.map((item) => {
                  const accessibleName =
                    item.kind === 'habit'
                      ? item.hidden
                        ? 'Hábito oculto'
                        : item.title
                      : item.hidden
                        ? 'Tarefa oculta'
                        : item.title;

                  const isAvoidItem = item.kind === 'habit' && Boolean(item.habit && isAvoid(item.habit));
                  const slipped = isAvoidItem && item.avoidStatus === 'slipped';
                  const cleanAvoid = isAvoidItem && (item.avoidStatus === 'in-progress' || item.avoidStatus === 'clean');
                  const canSlip = isAvoidItem && item.habit ? canSlipOn(item.habit, selectedDateKey, now) : false;
                  const avoidText = isAvoidItem ? avoidStatusLabel(item.avoidStatus, isToday) : '';
                  const struck = !isAvoidItem && item.done;
                  const amountGoal =
                    item.kind === 'habit' && item.habit && !isAvoidItem
                      ? normalizeAmountGoal(item.habit.amountGoal)
                      : undefined;
                  const amountVal =
                    amountGoal && item.habit
                      ? getProgress(progress, selectedDateKey, item.habit.id) || (item.done ? amountGoal.target : 0)
                      : 0;
                  const amountStepVal = amountGoal ? getAmountStep(amountGoal) : 1;
                  const amountText =
                    amountGoal && item.habit
                      ? amountLabel({ amountGoal }, amountVal, item.hidden)
                      : '';

                  return (
                    <div
                      key={item.id}
                      className={`p-3 rounded-2xl border flex items-center gap-3 transition-colors ${
                        slipped ? '!border-dashed ' : ''
                      }${
                        struck
                          ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800/70'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60'
                      }`}
                    >
                      {isAvoidItem ? (
                        <div
                          role="img"
                          aria-label={avoidText}
                          className={`w-7 h-7 rounded-xl border flex items-center justify-center shrink-0 ${
                            slipped
                              ? 'border-dashed border-zinc-400 dark:border-zinc-600 text-zinc-400 dark:text-zinc-500'
                              : cleanAvoid
                                ? 'border-zinc-950 dark:border-zinc-50 text-zinc-950 dark:text-zinc-50'
                                : 'border-zinc-200 dark:border-zinc-800 text-zinc-300 dark:text-zinc-600'
                          }`}
                        >
                          {slipped ? <ShieldOff className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                        </div>
                      ) : (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={item.done}
                          aria-label={`${item.done ? 'Desmarcar' : 'Marcar'} ${accessibleName}`}
                          onClick={() => handleToggleUntimed(item)}
                          className={`relative w-7 h-7 rounded-xl border flex items-center justify-center shrink-0 transition-colors before:absolute before:-inset-2 before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
                            item.done
                              ? 'bg-zinc-950 border-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:border-zinc-50 dark:text-zinc-950'
                              : 'bg-[#FAFAFA] dark:bg-[#09090B] border-zinc-300 dark:border-zinc-700 hover:border-zinc-950 dark:hover:border-zinc-50'
                          }`}
                        >
                          {item.done && <Check className="w-4 h-4 stroke-[2.5]" />}
                        </button>
                      )}

                      {item.kind === 'habit' && (
                        <span
                          className={`w-8 h-8 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0 ${
                            struck
                              ? 'bg-transparent text-zinc-400 dark:text-zinc-500'
                              : 'bg-zinc-50 dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200'
                          }`}
                        >
                          <HabitIcon iconKey={item.icon || 'target'} className="w-4 h-4" />
                        </span>
                      )}

                      {item.kind === 'habit' && item.habit ? (
                        <button
                          type="button"
                          onClick={() => onOpenHabitDetail(item.habit!.id)}
                          aria-label={`Ver detalhes de ${item.hidden ? 'hábito oculto' : item.title}`}
                          className="min-w-0 flex-1 text-left cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                        >
                          {item.hidden ? (
                            <p
                              className={`text-sm font-medium tracking-tight truncate ${
                                struck
                                  ? 'line-through text-zinc-400 dark:text-zinc-500'
                                  : 'text-zinc-950 dark:text-zinc-50'
                              }`}
                            >
                              <span className="font-mono tracking-widest text-xs opacity-60" aria-hidden="true">
                                {HIDDEN_TITLE}
                              </span>
                            </p>
                          ) : (
                            <p
                              className={`text-sm font-medium tracking-tight truncate ${
                                struck
                                  ? 'line-through text-zinc-400 dark:text-zinc-500'
                                  : 'text-zinc-950 dark:text-zinc-50'
                              }`}
                            >
                              {item.title}
                            </p>
                          )}
                          {isAvoidItem && (
                            <p className="text-[10px] font-mono text-zinc-600 dark:text-zinc-400 truncate mt-0.5">
                              {avoidText}
                            </p>
                          )}
                          {amountGoal && (
                            <p className="text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400 truncate mt-0.5">
                              {amountText}
                            </p>
                          )}
                        </button>
                      ) : (
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-medium tracking-tight truncate ${
                              struck
                                ? 'line-through text-zinc-400 dark:text-zinc-500'
                                : 'text-zinc-950 dark:text-zinc-50'
                            }`}
                          >
                            {item.title}
                          </p>
                        </div>
                      )}

                      {isAvoidItem && canSlip && item.habit ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (slipped) void undoSlip(item.habit!.id, selectedDateKey);
                            else void markSlip(item.habit!.id, selectedDateKey);
                          }}
                          aria-label={`${slipped ? 'Desfazer escorregão em' : 'Registrar escorregão em'} ${accessibleName}`}
                          className="relative px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[10px] font-mono text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors shrink-0 before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-['']"
                        >
                          {slipped ? 'Desfazer' : 'Escorreguei'}
                        </button>
                      ) : amountGoal && item.habit ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void incrementAmount(item.habit!.id, selectedDateKey, -amountStepVal)}
                            disabled={amountVal <= 0 && !item.done}
                            aria-label={`Diminuir ${accessibleName} em ${amountStepVal}`}
                            className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200 disabled:opacity-35 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                          >
                            <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void incrementAmount(item.habit!.id, selectedDateKey, amountStepVal)}
                            aria-label={`Aumentar ${accessibleName} em ${amountStepVal}`}
                            className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 shrink-0">
                          {item.kind === 'habit' ? 'Hábito' : 'Tarefa'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
};
