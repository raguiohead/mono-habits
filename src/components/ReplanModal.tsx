import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { BTN_PRIMARY, Switch } from './settingsControls';
import { useSettings } from '@/context/SettingsContext';
import { formatFriendlyDate, toDateKey } from '@/lib/dateUtils';
import { displayTitle } from '@/lib/discreet';
import { graceRemaining, monthKeyOf } from '@/lib/graces';
import {
  defaultReplanDestinations,
  type ReplanDestination,
  type ReplanGraceCandidate,
  type ReplanPlan,
  type TaskMove
} from '@/lib/replan';
import { formatTaskDue } from '@/lib/tasks';
import { type GracesMap, type Habit } from '@/types/habit';

interface ReplanModalProps {
  plan: ReplanPlan;
  habits: Habit[];
  graces: GracesMap;
  gracesPerMonth: number;
  now: Date;
  onClose: () => void;
  onApply: (payload: { moves: TaskMove[]; selectedGraces: ReplanGraceCandidate[] }) => Promise<void>;
}

const DESTINATION_OPTIONS: { value: ReplanDestination; label: string }[] = [
  { value: 'today', label: 'Hoje' },
  { value: 'tomorrow', label: 'Amanhã' },
  { value: 'none', label: 'Sem data' }
];

export const ReplanModal: React.FC<ReplanModalProps> = ({
  plan,
  habits,
  graces,
  gracesPerMonth,
  now,
  onClose,
  onApply
}) => {
  const { discreet } = useSettings();
  const todayKey = toDateKey(now);

  const allTasks = useMemo(
    () => [...plan.overdueTasks, ...plan.todayOpenTasks],
    [plan.overdueTasks, plan.todayOpenTasks]
  );

  const habitsById = useMemo(() => {
    const map = new Map<string, Habit>();
    for (const h of habits) map.set(h.id, h);
    return map;
  }, [habits]);

  // Destino por tarefa: "Hoje" para atrasadas, "Amanhã" para tarefas de hoje à noite
  const [destinations, setDestinations] = useState<Record<string, ReplanDestination>>(() =>
    defaultReplanDestinations(plan)
  );

  // Graças de ontem: desligado por padrão (graças são poucas)
  const [graceSelections, setGraceSelections] = useState<Record<string, boolean>>({});
  const [applying, setApplying] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (applying) return;
    setApplying(true);
    try {
      const defaults = defaultReplanDestinations(plan);
      const moves: TaskMove[] = allTasks.map((task) => ({
        taskId: task.id,
        to: destinations[task.id] ?? defaults[task.id] ?? 'tomorrow'
      }));
      const selectedGraces = plan.graceCandidates.filter((c) => Boolean(graceSelections[c.habitId]));
      await onApply({ moves, selectedGraces });
    } finally {
      setApplying(false);
    }
  };

  return (
    <ModalShell labelledBy="replan-modal-title" onClose={onClose} widthClass="sm:max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* SheetHeader */}
        <div className="flex items-center justify-between pb-3 border-b border-zinc-200/80 dark:border-zinc-800">
          <div>
            <h3 id="replan-modal-title" className="text-base font-semibold tracking-tight">
              Replanejar
            </h3>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
              {formatFriendlyDate(todayKey)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-11 h-11 -mr-2 flex items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Seção TAREFAS */}
        {allTasks.length > 0 && (
          <section className="space-y-3" aria-label="Tarefas">
            <h4 className="text-[11px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              Tarefas
            </h4>
            <div className="space-y-3.5">
              {allTasks.map((task) => {
                const defaults = defaultReplanDestinations(plan);
                const selected = destinations[task.id] ?? defaults[task.id] ?? 'tomorrow';
                return (
                  <div key={task.id} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-950 dark:text-zinc-50 truncate">
                        {task.title}
                      </span>
                      {task.dueDate && (
                        <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 shrink-0">
                          {formatTaskDue(task.dueDate, task.dueTime, now)}
                        </span>
                      )}
                    </div>
                    <div
                      role="radiogroup"
                      aria-label={`Destino de ${task.title}`}
                      className="grid grid-cols-3 gap-2"
                    >
                      {DESTINATION_OPTIONS.map((opt) => {
                        const isActive = selected === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={isActive}
                            onClick={() =>
                              setDestinations((prev) => ({ ...prev, [task.id]: opt.value }))
                            }
                            className={`min-h-[44px] px-1 rounded-xl border text-[11px] font-mono transition-colors flex items-center justify-center ${
                              isActive
                                ? 'bg-zinc-950 border-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:border-zinc-50 dark:text-zinc-950 font-semibold'
                                : 'bg-[#FAFAFA] dark:bg-[#09090B] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Seção HÁBITOS DE ONTEM */}
        {plan.graceCandidates.length > 0 && (
          <section className="space-y-2.5" aria-label="Hábitos de ontem">
            <h4 className="text-[11px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              Hábitos de ontem
            </h4>
            <div className="space-y-2">
              {plan.graceCandidates.map((candidate) => {
                const habit = habitsById.get(candidate.habitId);
                if (!habit) return null;
                const remaining = graceRemaining(
                  habit.id,
                  monthKeyOf(candidate.dateKey),
                  graces,
                  gracesPerMonth
                );
                const quotaLabel =
                  remaining === 1
                    ? `Resta 1 de ${gracesPerMonth} neste mês`
                    : `Restam ${remaining} de ${gracesPerMonth} neste mês`;
                return (
                  <div
                    key={habit.id}
                    className="px-3 py-1 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60"
                  >
                    <Switch
                      label={displayTitle(habit, discreet)}
                      description={`Usar dia de graça · ${quotaLabel}`}
                      checked={Boolean(graceSelections[habit.id])}
                      onChange={(next) =>
                        setGraceSelections((prev) => ({ ...prev, [habit.id]: next }))
                      }
                    />
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Ação principal */}
        <button type="submit" disabled={applying} className={`${BTN_PRIMARY} w-full disabled:opacity-50`}>
          Aplicar
        </button>
      </form>
    </ModalShell>
  );
};
