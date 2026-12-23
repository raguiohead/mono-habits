import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Sparkles, Calendar, ChevronDown, Check, Edit2 } from 'lucide-react';
import { WeeklyStrip } from './WeeklyStrip';
import { HabitItem } from './HabitItem';
import { Monolith } from './Monolith';
import { DayTimeline } from './DayTimeline';
import { PomoTasks } from './PomoTasks';
import { TaskEditModal } from './TaskEditModal';
import { InlineNotice } from './InlineNotice';
import { ReplanModal } from './ReplanModal';
import { useHabits } from '@/context/HabitsContext';
import { useTasks } from '@/context/TasksContext';
import { formatTaskDue, getTodayAndOverdueTasks, isTaskOverdue } from '@/lib/tasks';
import { DESKTOP_MEDIA_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { parseDateKey, formatFriendlyDate, toDateKey } from '@/lib/dateUtils';
import {
  PERIOD_LABEL,
  countSectionDone,
  getCurrentPeriod,
  groupHabitsByPeriod,
  isSectionComplete
} from '@/lib/periods';
import { getHabitsForDate, calculateDailyProgress } from '@/lib/analytics';
import { isDueOn } from '@/lib/weekly';
import { featuredIds, orderFeaturedFirst } from '@/lib/bento';
import { useSettings } from '@/context/SettingsContext';
import { getEffectiveCompletedIds, isAvoid } from '@/lib/avoid';
import { monolithAriaLabel, monolithState } from '@/lib/monolith';
import { pluralWord } from '@/lib/pluralize';
import { addGrace } from '@/lib/graces';
import {
  applyTaskMoves,
  buildReplanPlan,
  formatReplanNoticeText,
  hasReplanItems,
  type ReplanGraceCandidate,
  type TaskMove
} from '@/lib/replan';
import { getReplanDismissedDate, loadMonolithSeen, setReplanDismissedDate } from '@/lib/storage';
import { type GracesMap, type Habit, type HabitPeriod, type PomoTask } from '@/types/habit';

interface DailyFocusProps {
  onOpenCreateModal: () => void;
  onOpenEditModal: (habit: Habit) => void;
  onOpenHabitDetail: (habitId: string) => void;
}

export const DailyFocus: React.FC<DailyFocusProps> = ({
  onOpenCreateModal,
  onOpenEditModal,
  onOpenHabitDetail
}) => {
  const {
    habits,
    activeHabits,
    logs,
    graces,
    slips,
    selectedDateKey,
    toggleHabitCompletion,
    applyGrace,
    undoGrace,
    showToast,
    seedStarterHabits,
    setActiveTab
  } = useHabits();
  const { tasks, updateTask, toggleTaskDone, updateTasksBatch } = useTasks();

  const selectedDate = useMemo(() => parseDateKey(selectedDateKey), [selectedDateKey]);

  // Hábitos do dia: os de dias fixos pelo dia da semana; os de meta semanal aparecem todos os dias
  const scheduledHabits = useMemo(
    () => getHabitsForDate(activeHabits, selectedDate),
    [activeHabits, selectedDate]
  );

  // Check-ins do dia. Hábitos a evitar nunca "concluem" (só registram escorregões), então ficam de fora:
  // assim suas seções não recolhem sozinhas e o botão "Escorreguei" continua à vista
  const completedIds = useMemo(() => {
    const avoidIds = new Set(activeHabits.filter(isAvoid).map((h) => h.id));
    return (logs[selectedDateKey] || []).filter((id) => !avoidIds.has(id));
  }, [logs, selectedDateKey, activeHabits]);

  // O progresso do dia só conta o que ainda é devido: um hábito semanal com a meta da semana
  // cumprida (e não feito hoje) não pesa contra o dia
  const dueHabits = useMemo(
    () => scheduledHabits.filter((h) => isDueOn(h, selectedDate, logs)),
    [scheduledHabits, selectedDate, logs]
  );

  // Progresso: hábitos a evitar contam como feitos por padrão e perdem 1 ao escorregar
  const doneIds = useMemo(
    () => getEffectiveCompletedIds(scheduledHabits, selectedDateKey, logs, slips, new Date()),
    [scheduledHabits, selectedDateKey, logs, slips]
  );

  const progressPercent = useMemo(
    () => calculateDailyProgress(dueHabits, doneIds),
    [dueHabits, doneIds]
  );

  const completedCount = useMemo(
    () => dueHabits.filter((h) => doneIds.includes(h.id)).length,
    [dueHabits, doneIds]
  );

  // Monólito: camadas acumuladas + nitidez da última semana (64 px ao lado do número protagonista)
  const monolith = useMemo(
    () => monolithState({ habits, logs, slips, graces, today: new Date(), seenLevel: loadMonolithSeen() }),
    [habits, logs, slips, graces]
  );
  const monolithLabel = useMemo(() => monolithAriaLabel(monolith), [monolith]);

  // Layout bento: grade de 2 colunas, com os hábitos em destaque ocupando a largura toda
  const { settings, updateSettings, discreet } = useSettings();
  const focusView = settings.focusView;
  const bento = settings.focusLayout === 'bento';
  const gallery = settings.focusLayout === 'gallery';
  const featured = useMemo(() => featuredIds(activeHabits), [activeHabits]);
  // Galeria: 1 coluna abaixo de 480px, 2 a partir daí (o contêiner de 672px não comporta 3 cartões legíveis)
  const itemsClass = bento
    ? 'grid grid-cols-2 gap-2.5 items-stretch'
    : gallery
    ? 'grid grid-cols-1 min-[480px]:grid-cols-2 gap-2.5 items-stretch'
    : 'space-y-2.5';
  const renderHabit = (habit: Habit) => {
    const item = (
      <HabitItem
        key={habit.id}
        habit={{ ...habit, featured: featured.has(habit.id) }}
        variant={bento ? 'bento' : gallery ? 'gallery' : 'list'}
        isCompleted={completedIds.includes(habit.id)}
        onToggle={() => toggleHabitCompletion(habit.id, selectedDateKey)}
        onEdit={() => onOpenEditModal(habit)}
        onOpenDetail={() => onOpenHabitDetail(habit.id)}
      />
    );
    return bento || gallery ? (
      <div
        key={habit.id}
        className={featured.has(habit.id) ? (gallery ? 'min-[480px]:col-span-2' : 'col-span-2') : 'col-span-1 min-w-0'}
      >
        {item}
      </div>
    ) : (
      item
    );
  };

  // Agrupamento por período do dia (lista simples quando ninguém usa períodos)
  // Hábitos em destaque ficam fixados no topo da lista (ou da seção do período)
  const orderedHabits = useMemo(() => orderFeaturedFirst(scheduledHabits), [scheduledHabits]);
  const { grouped, sections } = useMemo(() => groupHabitsByPeriod(orderedHabits), [orderedHabits]);

  // Período atual, atualizado a cada minuto; só destacado ao ver o dia de hoje
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  const todayKey = toDateKey(now);
  const currentPeriod = selectedDateKey === todayKey ? getCurrentPeriod(now) : null;

  // Replanejar o dia: tarefas atrasadas, hábitos perdidos de ontem e (após 20:00) tarefas abertas de hoje
  const [replanDismissedDate, setReplanDismissedDateState] = useState<string | null>(() =>
    getReplanDismissedDate()
  );
  const [isReplanOpen, setIsReplanOpen] = useState(false);

  const replanPlan = useMemo(
    () =>
      buildReplanPlan({
        now,
        tasks,
        habits,
        logs,
        graces,
        slips,
        gracesPerMonth: settings.graceDaysPerMonth
      }),
    [now, tasks, habits, logs, graces, slips, settings.graceDaysPerMonth]
  );

  const showReplanNotice =
    selectedDateKey === todayKey &&
    replanDismissedDate !== todayKey &&
    hasReplanItems(replanPlan);

  const handleDismissReplan = () => {
    setReplanDismissedDate(todayKey);
    setReplanDismissedDateState(todayKey);
  };

  const handleApplyReplan = async (payload: {
    moves: TaskMove[];
    selectedGraces: ReplanGraceCandidate[];
  }) => {
    const applyNow = new Date();
    const applyTodayKey = toDateKey(applyNow);
    const prevDismissed = replanDismissedDate;

    const movedAll = applyTaskMoves(tasks, payload.moves, applyNow);
    const prevById = new Map(tasks.map((t) => [t.id, t]));
    const changedTasks: PomoTask[] = [];
    const prevTaskSnapshots: PomoTask[] = [];
    for (const nextTask of movedAll) {
      const prevTask = prevById.get(nextTask.id);
      if (prevTask && prevTask !== nextTask) {
        changedTasks.push(nextTask);
        prevTaskSnapshots.push(prevTask);
      }
    }

    if (changedTasks.length > 0) {
      await updateTasksBatch(changedTasks);
    }

    const appliedGraces: ReplanGraceCandidate[] = [];
    let anyGraceBlocked = false;
    for (const candidate of payload.selectedGraces) {
      const ok = await applyGrace(candidate.habitId, candidate.dateKey);
      if (ok) appliedGraces.push(candidate);
      else anyGraceBlocked = true;
    }

    const nextGraces: GracesMap = appliedGraces.reduce(
      (acc, g) => addGrace(acc, g.dateKey, g.habitId),
      graces
    );
    const remainingPlan = buildReplanPlan({
      now: applyNow,
      tasks: movedAll,
      habits,
      logs,
      graces: nextGraces,
      slips,
      gracesPerMonth: settings.graceDaysPerMonth
    });
    const dismissedOnApply = hasReplanItems(remainingPlan);
    if (dismissedOnApply) {
      setReplanDismissedDate(applyTodayKey);
      setReplanDismissedDateState(applyTodayKey);
    }

    setIsReplanOpen(false);

    if (changedTasks.length === 0 && appliedGraces.length === 0 && anyGraceBlocked) {
      return;
    }

    let undone = false;
    showToast('Dia replanejado.', {
      label: 'Desfazer',
      onClick: () => {
        if (undone) return;
        undone = true;
        void (async () => {
          if (prevTaskSnapshots.length > 0) {
            const undoAt = Math.max(Date.now(), applyNow.getTime() + 1);
            const restored = prevTaskSnapshots.map((t) => ({
              ...t,
              updatedAt: undoAt
            }));
            await updateTasksBatch(restored);
          }
          for (const g of appliedGraces) {
            await undoGrace(g.habitId, g.dateKey);
          }
          if (dismissedOnApply) {
            setReplanDismissedDate(prevDismissed);
            setReplanDismissedDateState(prevDismissed);
          }
          showToast('Replanejamento desfeito.');
        })();
      }
    });
  };

  // Escolhas manuais de abrir/recolher (só em memória). Uma escolha vale enquanto o estado de
  // conclusão da seção não mudar; ao concluir (ou reabrir) a seção, volta ao comportamento automático.
  const [overrides, setOverrides] = useState<Partial<Record<HabitPeriod, { open: boolean; complete: boolean }>>>({});
  useEffect(() => setOverrides({}), [selectedDateKey]);

  // Tarefas atrasadas e de hoje na visão Lista (não entram no progresso dos hábitos)
  const [todayTasksOpen, setTodayTasksOpen] = useState(true);
  const [editingTask, setEditingTask] = useState<PomoTask | null>(null);
  const todayTasks = useMemo(() => getTodayAndOverdueTasks(tasks, now), [tasks, now]);

  const isDesktop = useMediaQuery(DESKTOP_MEDIA_QUERY);

  const progressCard = (
    <div className="p-4 sm:p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 shadow-xs space-y-3 lg:h-full lg:flex lg:flex-col lg:justify-between">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              Progresso Diário
            </h2>
            <p className="text-sm font-semibold tracking-tight mt-0.5">
              {formatFriendlyDate(selectedDateKey)}
            </p>
          </div>

          {/* Número protagonista: largura reservada (5ch = "10/10") para não haver salto de layout */}
          <div className="flex items-baseline gap-3 flex-wrap" aria-live="polite" aria-atomic="true">
            <span className="sr-only">
              {completedCount} de {dueHabits.length}{' '}
              {pluralWord(dueHabits.length, 'hábito concluído', 'hábitos concluídos')}, {progressPercent}% do dia
            </span>
            <span
              aria-hidden="true"
              className="inline-block min-w-[5ch] text-5xl font-bold font-mono tabular-nums tracking-tighter leading-none"
            >
              {completedCount}/{dueHabits.length}
            </span>
            <span
              aria-hidden="true"
              className="text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400"
            >
              <span className="inline-block min-w-[3ch] text-right">{progressPercent}%</span> do dia
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('stats')}
          aria-label={monolithLabel}
          title={monolithLabel}
          className="shrink-0 w-16 h-16 rounded-xl flex items-center justify-center hover:bg-zinc-100/80 dark:hover:bg-zinc-800/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
        >
          <Monolith level={monolith.level} clarity={monolith.clarity} size={64} decorative />
        </button>
      </div>

      {/* Barra de Progresso Monocromática */}
      <div className="w-full h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden border border-zinc-200/50 dark:border-zinc-800">
        <div
          className="h-full bg-zinc-950 dark:bg-zinc-50 transition-all duration-300 rounded-full"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  );

  const habitsSection = (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1 min-h-[20px]">
        <h3 className="text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
          Hábitos do Dia ({scheduledHabits.length})
        </h3>
        <button
          onClick={onOpenCreateModal}
          className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Novo Hábito</span>
        </button>
      </div>

      {/* Empty States */}
      {activeHabits.length === 0 ? (
        <div className="p-8 sm:p-10 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 text-center space-y-4 bg-zinc-50/50 dark:bg-zinc-900/20">
          <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
            <Sparkles className="w-6 h-6 text-zinc-600 dark:text-zinc-300" />
          </div>
          <div>
            <h4 className="text-sm font-semibold">Nenhum hábito cadastrado</h4>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 max-w-sm mx-auto">
              Comece do zero ou carregue hábitos minimalistas pré-configurados para testar o fluxo.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              onClick={seedStarterHabits}
              className="px-4 py-2 rounded-xl text-xs font-medium border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
            >
              Carregar 4 Hábitos Exemplo
            </button>
            <button
              onClick={onOpenCreateModal}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
            >
              Criar Meu Primeiro Hábito
            </button>
          </div>
        </div>
      ) : scheduledHabits.length === 0 ? (
        <div className="p-8 rounded-2xl border border-zinc-200 dark:border-zinc-800/80 text-center space-y-2 bg-white dark:bg-zinc-900/40">
          <Calendar className="w-8 h-8 mx-auto text-zinc-400 opacity-60" />
          <h4 className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Nenhum hábito programado para este dia
          </h4>
          <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
            Aproveite seu descanso ou ajuste a frequência semanal dos seus hábitos na aba "Hábitos & Rotinas".
          </p>
        </div>
      ) : (
        <div className={grouped ? 'space-y-4' : itemsClass}>
          {grouped
            ? sections.map((section) => {
                const complete = isSectionComplete(section, completedIds);
                const override = overrides[section.period];
                const open = override && override.complete === complete ? override.open : !complete;
                const done = countSectionDone(section, doneIds);
                const isCurrent = section.period === currentPeriod;
                const panelId = `period-${section.period}`;
                return (
                  <section
                    key={section.period}
                    aria-label={PERIOD_LABEL[section.period]}
                    // A barra fica na margem da página, para os cartões manterem a largura total
                    className={`relative before:absolute before:-left-2.5 before:inset-y-1 before:w-0.5 before:rounded-full before:transition-colors ${
                      isCurrent ? 'before:bg-zinc-950 dark:before:bg-zinc-50' : 'before:bg-zinc-200 dark:before:bg-zinc-800'
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={panelId}
                      onClick={() =>
                        setOverrides((prev) => ({ ...prev, [section.period]: { open: !open, complete } }))
                      }
                      className={`w-full min-h-[44px] px-1 flex items-center justify-between gap-3 text-xs font-mono uppercase tracking-wider transition-opacity ${
                        isCurrent
                          ? 'text-zinc-950 dark:text-zinc-50 font-semibold'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      <span>{PERIOD_LABEL[section.period]}</span>
                      <span className="flex items-center gap-2 tabular-nums">
                        {done}/{section.habits.length}
                        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
                      </span>
                    </button>
                    {open && (
                      <div id={panelId} className={`${itemsClass} pb-1`}>
                        {section.habits.map(renderHabit)}
                      </div>
                    )}
                  </section>
                );
              })
            : orderedHabits.map(renderHabit)}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {isDesktop ? (
        <>
          {/* Faixa Superior Desktop: Fita Semanal + Progresso Diário lado a lado */}
          <div className="grid grid-cols-12 gap-5 xl:gap-6 items-stretch">
            <div className="col-span-7 xl:col-span-8 p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 shadow-xs flex flex-col justify-between">
              <WeeklyStrip />
            </div>
            <div className="col-span-5 xl:col-span-4">{progressCard}</div>
          </div>

          {/* Aviso de Replanejamento */}
          {showReplanNotice && (
            <InlineNotice
              text={formatReplanNoticeText(replanPlan)}
              actionLabel="Replanejar"
              onAction={() => setIsReplanOpen(true)}
              onDismiss={handleDismissReplan}
              regionLabel="Replanejar o dia"
              dismissLabel="Dispensar aviso de replanejamento"
            />
          )}

          {/* Grade Desktop Multi-Colunas: lg (2 colunas) | xl+ (3 colunas: Hábitos | Tarefas | Agenda) */}
          <div
            data-testid="desktop-focus-grid"
            className="grid grid-cols-12 gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] xl:gap-6 items-start"
          >
            <div className="col-span-7 xl:col-span-1 min-w-0">{habitsSection}</div>

            <div className="col-span-7 xl:col-span-1 min-w-0">
              <PomoTasks compact inputId="focus-quick-task-input" />
            </div>

            <div className="col-span-5 col-start-8 row-start-1 row-span-2 xl:col-span-1 xl:col-start-auto xl:row-start-auto xl:row-span-1 min-w-0 space-y-3">
              <div className="flex items-center justify-between px-1 min-h-[20px]">
                <h3 className="text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  Agenda do Dia
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {formatFriendlyDate(selectedDateKey)}
                </span>
              </div>
              <DayTimeline
                selectedDateKey={selectedDateKey}
                now={now}
                onOpenHabitDetail={onOpenHabitDetail}
                hideUntimed
              />
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Fita Semanal */}
          <WeeklyStrip />

          {/* Aviso de Replanejamento */}
          {showReplanNotice && (
            <InlineNotice
              text={formatReplanNoticeText(replanPlan)}
              actionLabel="Replanejar"
              onAction={() => setIsReplanOpen(true)}
              onDismiss={handleDismissReplan}
              regionLabel="Replanejar o dia"
              dismissLabel="Dispensar aviso de replanejamento"
            />
          )}

          {/* Alternância Lista | Dia */}
          <div
            role="tablist"
            aria-label="Modo de visualização do Foco"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={focusView === 'list'}
              onClick={() => updateSettings({ focusView: 'list' })}
              className={`min-h-[44px] rounded-lg text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
                focusView === 'list'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-xs'
                  : 'font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50'
              }`}
            >
              Lista
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={focusView === 'day'}
              onClick={() => updateSettings({ focusView: 'day' })}
              className={`min-h-[44px] rounded-lg text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
                focusView === 'day'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-xs'
                  : 'font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50'
              }`}
            >
              Dia
            </button>
          </div>

          {focusView === 'day' ? (
            <DayTimeline
              selectedDateKey={selectedDateKey}
              now={now}
              onOpenHabitDetail={onOpenHabitDetail}
            />
          ) : (
            <>
              {/* Cabeçalho da Data & Barra de Progresso */}
              {progressCard}

              {/* Lista de Hábitos */}
              {habitsSection}

              {/* Tarefas de hoje (atrasadas e de hoje) */}
              {todayTasks.length > 0 && (
                <section aria-label="Tarefas de hoje" className="space-y-2.5 pt-2">
                  <button
                    type="button"
                    aria-expanded={todayTasksOpen}
                    aria-controls="focus-today-tasks-panel"
                    onClick={() => setTodayTasksOpen((open) => !open)}
                    className="w-full min-h-[44px] px-1 flex items-center justify-between gap-3 text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors"
                  >
                    <span>Tarefas de hoje ({todayTasks.length})</span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform ${todayTasksOpen ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>

                  {todayTasksOpen && (
                    <ul id="focus-today-tasks-panel" className="space-y-2">
                      {todayTasks.map((task) => {
                        const label = discreet ? '••••• (Tarefa)' : task.title;
                        const overdue = isTaskOverdue(task, now);
                        const due = task.dueDate ? formatTaskDue(task.dueDate, task.dueTime, now) : undefined;
                        return (
                          <li
                            key={task.id}
                            data-testid="focus-today-task"
                            className={`p-3 rounded-2xl border bg-white dark:bg-zinc-900/60 flex items-center gap-2 transition-colors ${
                              overdue
                                ? 'border-dashed border-zinc-400 dark:border-zinc-600'
                                : 'border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={task.done}
                              aria-label={`Marcar "${label}" como concluída`}
                              onClick={() => void toggleTaskDone(task.id)}
                              className="w-11 h-11 -m-1.5 flex items-center justify-center shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                            >
                              <span className="w-5 h-5 rounded-md border border-zinc-300 dark:border-zinc-700 flex items-center justify-center hover:border-zinc-950 dark:hover:border-zinc-50 transition-colors">
                                {task.done && <Check className="w-3.5 h-3.5 text-zinc-950 dark:text-zinc-50" />}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setEditingTask(task)}
                              className="min-w-0 flex-1 text-left py-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                            >
                              <span className="block text-sm font-medium text-zinc-950 dark:text-zinc-50 truncate">
                                {label}
                              </span>
                              {due && (
                                <span
                                  className={`block font-mono text-[11px] uppercase tracking-wider tabular-nums mt-0.5 ${
                                    overdue
                                      ? 'font-semibold text-zinc-800 dark:text-zinc-200'
                                      : 'text-zinc-600 dark:text-zinc-400'
                                  }`}
                                >
                                  {due}
                                  {overdue && <span className="sr-only"> (atrasada)</span>}
                                </span>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => setEditingTask(task)}
                              aria-label={`Editar "${label}"`}
                              className="w-11 h-11 -m-1.5 rounded-xl flex items-center justify-center shrink-0 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                            >
                              <Edit2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )}
            </>
          )}
        </>
      )}

      {editingTask && (
        <TaskEditModal
          task={editingTask}
          onClose={() => setEditingTask(null)}
          onSave={updateTask}
        />
      )}

      {isReplanOpen && (
        <ReplanModal
          plan={replanPlan}
          habits={habits}
          graces={graces}
          gracesPerMonth={settings.graceDaysPerMonth}
          now={now}
          onClose={() => setIsReplanOpen(false)}
          onApply={handleApplyReplan}
        />
      )}
    </div>
  );
};
