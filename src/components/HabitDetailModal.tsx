import React, { useEffect } from 'react';
import {
  X,
  Check,
  Lock,
  Flame,
  Pin,
  Archive,
  RotateCcw,
  Edit3,
  Eye,
  EyeOff,
  Trash2,
  Bell,
  Clock,
  Calendar,
  Minus,
  Plus,
  ShieldCheck,
  ShieldOff,
  Target,
  Timer
} from 'lucide-react';
import { type Habit } from '@/types/habit';
import { useHabits } from '@/context/HabitsContext';
import { useGoals } from '@/context/GoalsContext';
import { computeGoalProgress, formatGoalValue } from '@/lib/goals';
import { ModalShell } from './ModalShell';
import { HabitIcon } from './HabitIcon';
import { HabitCover } from './HabitCover';
import { formatFrequency, useHabitDayState } from '@/hooks/useHabitDayState';
import { goalLabel } from '@/lib/pomoGoals';
import { formatFriendlyDate } from '@/lib/dateUtils';
import { HIDDEN_TITLE } from '@/lib/discreet';
import { PERIOD_LABEL, normalizePeriod } from '@/lib/periods';
import { hasWeeklyTarget, isScheduledOn, targetForWeek, weekStartKey } from '@/lib/weekly';
import { isValidTime } from '@/lib/settings';
import { countHabitCompletions } from '@/lib/monolith';
import { pluralWord } from '@/lib/pluralize';

interface HabitDetailModalProps {
  habitId: string | null;
  onClose: () => void;
  onEdit: (habit: Habit) => void;
  onConfirmDelete: (habit: Habit) => void;
  onCreateGoalForHabit?: (habitId: string) => void;
}

const HabitDetailBody: React.FC<{
  habit: Habit;
  onClose: () => void;
  onEdit: (habit: Habit) => void;
  onConfirmDelete: (habit: Habit) => void;
  onCreateGoalForHabit?: (habitId: string) => void;
}> = ({ habit, onClose, onEdit, onConfirmDelete, onCreateGoalForHabit }) => {
  const {
    habits,
    logs,
    progress: habitProgress,
    slips,
    toggleHabitCompletion,
    toggleHideTitle,
    toggleArchiveHabit
  } = useHabits();
  const { getGoalsForHabit } = useGoals();
  const linkedGoals = getGoalsForHabit(habit.id);

  const {
    now,
    selectedDate,
    selectedDateKey,
    isToday,
    hidden,
    discreet,
    eyeLabel,
    label,
    avoid,
    isCompleted,
    lock,
    streak,
    bestStreak,
    milestone,
    slippedHere,
    canSlip,
    avoidStatus,
    avoidText,
    perMonth,
    graced,
    graceLeft,
    showGraceAction,
    showNoGrace,
    weeklyHabit,
    unit,
    bestUnit,
    week,
    isCurrentWeek,
    progress,
    amountGoal,
    amountValue,
    amountStep,
    amountMax,
    amountRatio,
    amountText,
    handleAmountDelta,
    vibrateToggle,
    applyGrace,
    undoGrace,
    markSlip,
    undoSlip
  } = useHabitDayState(habit);

  const scheduledHere = !habit.archived && isScheduledOn(habit, selectedDate);
  const period = normalizePeriod(habit.period);
  const hasReminder = !avoid && isValidTime(habit.reminderTime);
  const weeklyTarget = hasWeeklyTarget(habit)
    ? targetForWeek(habit, weekStartKey(selectedDate)) ?? habit.weeklyTarget ?? 0
    : null;
  const totalCheckIns = countHabitCompletions(habit, logs, slips, now);

  const handleToggleDay = () => {
    if (avoid) return;
    vibrateToggle();
    toggleHabitCompletion(habit.id, selectedDateKey);
  };

  const scheduleRows: { icon: React.ReactNode; text: string }[] = [];
  scheduleRows.push({
    icon: <Calendar className="w-3.5 h-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />,
    text: weeklyTarget !== null ? `${weeklyTarget}x por semana` : formatFrequency(habit.frequency)
  });
  if (period !== 'any') {
    scheduleRows.push({
      icon: <Clock className="w-3.5 h-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />,
      text: `Período: ${PERIOD_LABEL[period]}`
    });
  }
  if (hasReminder) {
    scheduleRows.push({
      icon: <Bell className="w-3.5 h-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />,
      text: `Lembrete às ${habit.reminderTime}`
    });
  }
  if (amountGoal) {
    const goalText = hidden
      ? `Meta diária: ${amountGoal.target}`
      : amountGoal.type === 'minutes'
      ? `Meta diária: ${amountGoal.target} min`
      : amountGoal.unit
      ? `Meta diária: ${amountGoal.target} ${amountGoal.unit}`
      : `Meta diária: ${amountGoal.target}`;
    scheduleRows.push({
      icon: <Target className="w-3.5 h-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />,
      text: goalText
    });
  }
  if (habit.pomoGoal) {
    const pomoText =
      habit.pomoGoal.type === 'minutes'
        ? `Meta no Pomo: ${habit.pomoGoal.target} min de foco`
        : `Meta no Pomo: ${habit.pomoGoal.target} ${pluralWord(habit.pomoGoal.target, 'foco', 'focos')}`;
    scheduleRows.push({
      icon: <Timer className="w-3.5 h-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />,
      text: pomoText
    });
  }

  // Texto visível do botão de olho sempre coerente com a ação real (habit.hideTitle) e com hideTitleButtonLabel
  const eyeActionText = discreet
    ? habit.hideTitle
      ? 'Liberar'
      : 'Manter oculto'
    : habit.hideTitle
    ? 'Mostrar'
    : 'Ocultar';

  return (
    <ModalShell
      labelledBy="habit-detail-title"
      onClose={onClose}
      placement="center"
      scrollLayout="content"
      widthClass="sm:max-w-lg"
    >
      {/* Cabeçalho fixo: selos e botão fechar (44px) sempre visíveis */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-5 pt-3.5 pb-2.5 border-b border-zinc-100 dark:border-zinc-800/80">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="px-2 py-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            {habit.category}
          </span>
          {avoid && (
            <span className="px-2 py-0.5 rounded-md border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 text-[10px] font-mono uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
              Evitar
            </span>
          )}
          {habit.featured && !habit.archived && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-zinc-900 dark:border-zinc-200 text-[10px] font-mono uppercase tracking-wider text-zinc-950 dark:text-zinc-50">
              <Pin className="w-3 h-3" aria-hidden="true" />
              Fixado
            </span>
          )}
          {habit.archived && (
            <span className="px-2 py-0.5 rounded-md border border-dashed border-zinc-400 dark:border-zinc-600 text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              Arquivado
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar detalhes"
          title="Fechar"
          className="w-11 h-11 -mr-2 rounded-xl flex items-center justify-center shrink-0 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Área central rolável */}
      <div
        data-testid="habit-detail-body"
        className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4"
      >
        {/* Capa opcional com altura reduzida */}
        {habit.cover && (
          <div className="rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800">
            <HabitCover cover={habit.cover} aspectRatio={3.5} scale={0.75} className="w-full max-h-24" />
          </div>
        )}

        {/* Identidade: ícone + título completo + descrição completa */}
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200">
            <HabitIcon iconKey={habit.icon} className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="habit-detail-title"
              className="text-lg font-semibold tracking-tight leading-snug break-words text-zinc-950 dark:text-zinc-50"
            >
              {hidden ? (
                <>
                  <span className="font-mono tracking-widest text-sm opacity-60" aria-hidden="true">
                    {HIDDEN_TITLE}
                  </span>
                  <span className="sr-only">Hábito oculto</span>
                </>
              ) : (
                habit.title
              )}
            </h2>
            {habit.description && !hidden && (
              <p className="mt-1.5 text-sm leading-relaxed break-words whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">
                {habit.description}
              </p>
            )}
          </div>
        </div>

        {/* Ação principal do dia selecionado */}
        {scheduledHere && (
          <section
            aria-label={isToday ? 'Status de hoje' : `Status de ${formatFriendlyDate(selectedDateKey)}`}
            className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                {isToday ? 'Hoje' : formatFriendlyDate(selectedDateKey)}
              </h3>
              {avoid ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-700 dark:text-zinc-300">
                  {slippedHere ? (
                    <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {avoidStatus === 'slipped'
                    ? 'Escorregou'
                    : avoidStatus === 'in-progress'
                    ? 'Em andamento'
                    : avoidStatus === 'clean'
                    ? 'Limpo'
                    : avoidText}
                </span>
              ) : isCompleted ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-zinc-950 dark:text-zinc-50">
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                  Concluído
                </span>
              ) : graced ? (
                <span className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                  Graça usada
                </span>
              ) : (
                <span className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                  Pendente
                </span>
              )}
            </div>

            {avoid ? (
              <div className="space-y-2.5">
                <p className="text-xs text-zinc-700 dark:text-zinc-300">{avoidText}</p>
                {canSlip && (
                  <button
                    type="button"
                    onClick={() => {
                      if (slippedHere) void undoSlip(habit.id, selectedDateKey);
                      else void markSlip(habit.id, selectedDateKey);
                    }}
                    className={`w-full min-h-[44px] px-4 rounded-xl text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
                      slippedHere
                        ? 'border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        : 'border-zinc-950 dark:border-zinc-50 bg-zinc-950 dark:bg-zinc-50 text-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200'
                    }`}
                  >
                    {slippedHere ? 'Desfazer escorregão' : 'Escorreguei'}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {/* Progresso de quantidade/tempo com botões −/+ */}
                {amountGoal && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => handleAmountDelta(-amountStep)}
                        disabled={amountValue <= 0 && !isCompleted}
                        aria-label={`Diminuir ${label} em ${amountStep}`}
                        className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0 transition-colors disabled:opacity-35 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                      >
                        <Minus className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <div className="text-center min-w-0">
                        <span className="text-sm font-mono font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                          {amountText}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAmountDelta(amountStep)}
                        disabled={amountValue >= amountMax}
                        aria-label={`Aumentar ${label} em ${amountStep}`}
                        className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0 transition-colors disabled:opacity-35 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`Progresso de ${label}`}
                      aria-valuemin={0}
                      aria-valuemax={amountGoal.target}
                      aria-valuenow={Math.min(amountValue, amountGoal.target)}
                      className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden"
                    >
                      <div
                        className="h-full rounded-full bg-zinc-950 dark:bg-zinc-50 transition-[width] duration-300"
                        style={{ width: `${Math.round(amountRatio * 100)}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Progresso da meta do Pomo */}
                {progress && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                      <span>Meta com Pomo</span>
                      <span>{goalLabel(progress)}</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Meta com Pomo"
                      aria-valuemin={0}
                      aria-valuemax={progress.target}
                      aria-valuenow={progress.current}
                      className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden"
                    >
                      <div
                        className="h-full rounded-full bg-zinc-950 dark:bg-zinc-50 transition-[width] duration-300"
                        style={{ width: `${Math.round(progress.ratio * 100)}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Progresso da meta semanal */}
                {week && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                      <span>{isCurrentWeek ? 'Progresso nesta semana' : 'Progresso na semana'}</span>
                      <span>
                        {week.count}/{week.target}
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Meta da semana"
                      aria-valuemin={0}
                      aria-valuemax={week.target}
                      aria-valuenow={Math.min(week.count, week.target)}
                      className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden"
                    >
                      <div
                        className="h-full rounded-full bg-zinc-950 dark:bg-zinc-50 transition-[width] duration-300"
                        style={{ width: `${Math.round(Math.min(1, week.count / week.target) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Botão principal: Marcar / Desmarcar */}
                <button
                  type="button"
                  onClick={handleToggleDay}
                  aria-disabled={lock ? true : undefined}
                  aria-label={
                    isCompleted
                      ? `Desmarcar ${label}`
                      : lock
                      ? `${label}: bloqueado até cumprir a meta do Pomo (${lock.label})`
                      : `Marcar ${label} como feito`
                  }
                  className={`w-full min-h-[44px] px-4 rounded-xl text-xs font-medium flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
                    isCompleted
                      ? 'border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      : lock
                      ? 'border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                      : 'bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200'
                  }`}
                >
                  {lock ? (
                    <>
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Bloqueado pela meta do Pomo</span>
                    </>
                  ) : isCompleted ? (
                    <>
                      <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                      <span>Desmarcar</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Marcar como feito</span>
                    </>
                  )}
                </button>

                {lock && (
                  <p className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 leading-snug">
                    Cumpra a meta do Pomo ({lock.label}) para concluir este hábito.
                  </p>
                )}

                {/* Dia de graça */}
                {graced && (
                  <div className="flex items-center justify-between gap-2 pt-1 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                    <span>Dia de graça usado neste dia</span>
                    <button
                      type="button"
                      onClick={() => void undoGrace(habit.id, selectedDateKey)}
                      className="min-h-[36px] px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                    >
                      Desfazer
                    </button>
                  </div>
                )}
                {showGraceAction && (
                  <button
                    type="button"
                    onClick={() => void applyGrace(habit.id, selectedDateKey)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 text-[11px] font-mono text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                  >
                    Usar dia de graça ({graceLeft} de {perMonth} neste mês)
                  </button>
                )}
                {showNoGrace && (
                  <p className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                    Sem dia de graça neste mês
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {/* Números */}
        <section aria-label="Estatísticas do hábito" className="grid grid-cols-2 gap-2.5">
          <div className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
            <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              {avoid ? 'Dias limpos' : 'Ofensiva atual'}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-lg font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              <Flame
                className={`w-4 h-4 shrink-0 ${
                  streak > 0
                    ? 'text-zinc-950 dark:text-zinc-100 fill-zinc-950 dark:fill-zinc-100'
                    : 'text-zinc-400 dark:text-zinc-600'
                }`}
                aria-hidden="true"
              />
              <span>{streak}</span>
              <span className="text-xs font-normal text-zinc-600 dark:text-zinc-400">{unit}</span>
            </p>
          </div>

          <div className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
            <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              {avoid ? 'Melhor sequência' : 'Melhor ofensiva'}
            </p>
            <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {bestStreak}{' '}
              <span className="text-xs font-normal text-zinc-600 dark:text-zinc-400">{bestUnit}</span>
            </p>
          </div>

          <div className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
            <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              {avoid ? 'Total limpos' : 'Check-ins'}
            </p>
            <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {totalCheckIns}
            </p>
          </div>

          <div className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
            <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              Maior marco
            </p>
            <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {milestone !== null ? (
                <>
                  {milestone}{' '}
                  <span className="text-xs font-normal text-zinc-600 dark:text-zinc-400">
                    {weeklyHabit ? 'sem' : 'dias'}
                  </span>
                </>
              ) : (
                <span className="text-zinc-400 dark:text-zinc-600">—</span>
              )}
            </p>
          </div>
        </section>

        {/* Agenda */}
        <section aria-label="Agenda do hábito" className="space-y-2">
          <h3 className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            Agenda
          </h3>
          <ul className="space-y-1.5">
            {scheduleRows.map((row, idx) => (
              <li
                key={idx}
                className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300"
              >
                {row.icon}
                <span>{row.text}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Metas ligadas */}
        <section aria-label="Metas ligadas ao hábito" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              Metas
            </h3>
            {onCreateGoalForHabit && linkedGoals.length === 0 && (
              <button
                type="button"
                onClick={() => onCreateGoalForHabit(habit.id)}
                className="min-h-[44px] px-2 -mr-2 inline-flex items-center text-xs font-medium underline text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-zinc-50 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
              >
                Criar meta
              </button>
            )}
          </div>
          {linkedGoals.length === 0 ? (
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Nenhuma meta ligada a este hábito.
            </p>
          ) : (
            <ul className="space-y-2">
              {linkedGoals.map((g) => {
                const res = computeGoalProgress(g, habits, logs, habitProgress, slips, now);
                const valText = formatGoalValue(g, res, habit, hidden);
                return (
                  <li
                    key={g.id}
                    className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 space-y-1.5"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {hidden ? HIDDEN_TITLE : g.title}
                      </span>
                      <span className="shrink-0 text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                        {valText}
                      </span>
                    </div>
                    {g.kind !== 'intention' && (
                      <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-zinc-900 dark:bg-zinc-100"
                          style={{ width: `${res.percent}%` }}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Rodapé fixo: Editar, Ocultar/Mostrar, Arquivar/Restaurar e Excluir sempre visíveis */}
      <div
        data-testid="habit-detail-footer"
        className="shrink-0 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] px-4 py-2.5 space-y-2"
      >
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onEdit(habit)}
            className="min-h-[44px] px-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
          >
            <Edit3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Editar</span>
          </button>

          <button
            type="button"
            onClick={() => toggleHideTitle(habit)}
            aria-label={eyeLabel}
            title={eyeLabel}
            className="min-h-[44px] px-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[11px] font-medium text-zinc-900 dark:text-zinc-100 flex items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
          >
            {habit.hideTitle ? (
              <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{eyeActionText}</span>
          </button>

          <button
            type="button"
            onClick={() => toggleArchiveHabit(habit)}
            className="min-h-[44px] px-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
          >
            {habit.archived ? (
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Archive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{habit.archived ? 'Restaurar' : 'Arquivar'}</span>
          </button>
        </div>

        {/* Excluir separado das demais ações */}
        <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex justify-end">
          <button
            type="button"
            onClick={() => onConfirmDelete(habit)}
            className="min-h-[44px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Excluir</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

export const HabitDetailModal: React.FC<HabitDetailModalProps> = ({
  habitId,
  onClose,
  onEdit,
  onConfirmDelete,
  onCreateGoalForHabit
}) => {
  const { habits } = useHabits();
  const habit = habitId ? habits.find((h) => h.id === habitId) ?? null : null;

  useEffect(() => {
    if (habitId && !habit) {
      onClose();
    }
  }, [habitId, habit, onClose]);

  if (!habitId || !habit) return null;

  return (
    <HabitDetailBody
      habit={habit}
      onClose={onClose}
      onEdit={onEdit}
      onConfirmDelete={onConfirmDelete}
      onCreateGoalForHabit={onCreateGoalForHabit}
    />
  );
};
