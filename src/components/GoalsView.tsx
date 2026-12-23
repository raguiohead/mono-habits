import React, { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  Edit3,
  Minus,
  Plus,
  RotateCcw,
  Target,
  Trash2,
  AlertCircle
} from 'lucide-react';
import { type Goal } from '@/types/goal';
import { useHabits } from '@/context/HabitsContext';
import { useGoals } from '@/context/GoalsContext';
import { useDiscreet } from '@/context/SettingsContext';
import { HabitIcon } from './HabitIcon';
import { HIDDEN_LABEL, HIDDEN_TITLE } from '@/lib/discreet';
import {
  PACE_LABEL,
  computeGoalProgress,
  formatGoalDeadline,
  formatGoalValue
} from '@/lib/goals';

interface GoalsViewProps {
  onOpenCreateGoal: () => void;
  onOpenEditGoal: (goal: Goal) => void;
  onConfirmDeleteGoal: (goal: Goal) => void;
}

const GoalCard: React.FC<{
  goal: Goal;
  onEdit: (goal: Goal) => void;
  onDelete: (goal: Goal) => void;
}> = ({ goal, onEdit, onDelete }) => {
  const { habits, logs, progress, slips } = useHabits();
  const { adjustManualGoal, toggleGoalDone, toggleArchiveGoal } = useGoals();
  const { active: discreet, isHidden } = useDiscreet();

  const today = new Date();
  const habit = goal.habitId ? habits.find((h) => h.id === goal.habitId) : undefined;
  const hidden = discreet || (habit ? isHidden(habit) : false);
  const res = computeGoalProgress(goal, habits, logs, progress, slips, today);
  const valueText = formatGoalValue(goal, res, habit, hidden);
  const deadlineText = formatGoalDeadline(goal, today);
  const displayGoalTitle = hidden ? HIDDEN_TITLE : goal.title;
  const ariaGoalName = hidden ? 'meta oculta' : goal.title;

  return (
    <article
      data-testid="goal-card"
      className={`p-4 rounded-2xl border bg-white dark:bg-zinc-900 shadow-xs space-y-3 transition-colors ${
        res.reached && !goal.archived
          ? 'border-zinc-900 dark:border-zinc-100'
          : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h4 className="text-sm font-medium tracking-tight text-zinc-950 dark:text-zinc-50 break-words">
            {hidden ? (
              <span className="font-mono tracking-widest text-xs opacity-60" aria-label="Meta oculta">
                {displayGoalTitle}
              </span>
            ) : (
              displayGoalTitle
            )}
          </h4>

          {/* Vínculo com hábito ou aviso de hábito removido */}
          {habit && (
            <p className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
              <HabitIcon iconKey={habit.icon} className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {hidden ? HIDDEN_LABEL : habit.title}
                {habit.archived ? ' · arquivado' : ''}
              </span>
            </p>
          )}
          {res.habitMissing && (
            <p className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Hábito removido</span>
              <button
                type="button"
                onClick={() => onEdit(goal)}
                className="min-h-[44px] px-2 inline-flex items-center underline hover:text-zinc-950 dark:hover:text-zinc-50 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
              >
                Editar
              </button>
            </p>
          )}

          {goal.note && !hidden && (
            <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2">{goal.note}</p>
          )}
        </div>

        {/* Badge alcançada / cumprida nesta semana */}
        {res.reached && res.group !== 'ended' && (
          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-mono uppercase tracking-wider bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950">
            <Check className="w-3 h-3" aria-hidden="true" />
            {goal.cadence === 'week' ? 'Cumprida nesta semana' : 'Alcançada'}
          </span>
        )}
      </div>

      {/* Progresso */}
      {goal.kind !== 'intention' ? (
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
              {valueText}
            </span>
            <span className="font-mono tabular-nums text-[11px] text-zinc-600 dark:text-zinc-400">
              {res.percent}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={res.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Progresso de ${ariaGoalName}: ${res.percent}%`}
            className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-zinc-900 dark:bg-zinc-100 transition-all duration-300 motion-reduce:transition-none"
              style={{ width: `${res.percent}%` }}
            />
          </div>
          {goal.cadence === 'week' && res.weeksTotal > 0 && res.group !== 'ended' && (
            <p className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
              {res.weeksMet} de {res.weeksTotal} {res.weeksTotal === 1 ? 'semana cumprida' : 'semanas cumpridas'}
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-zinc-600 dark:text-zinc-400">{valueText}</p>
      )}

      {/* Prazo, ritmo e controles diretos */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
          <span>{deadlineText}</span>
          {res.pace && (
            <>
              <span aria-hidden="true">·</span>
              <span
                className={
                  res.pace === 'on-track'
                    ? 'text-zinc-900 dark:text-zinc-100 font-medium'
                    : 'text-zinc-600 dark:text-zinc-400'
                }
              >
                {PACE_LABEL[res.pace]}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 ml-auto">
          {goal.kind === 'manual' && !goal.archived && (
            <div className="flex items-center gap-1 mr-1">
              <button
                type="button"
                onClick={() => void adjustManualGoal(goal.id, -1, { discreet: hidden })}
                disabled={res.current <= 0}
                aria-label={`Diminuir progresso de ${ariaGoalName}`}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 disabled:opacity-40 transition-colors"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void adjustManualGoal(goal.id, 1, { discreet: hidden })}
                aria-label={`Aumentar progresso de ${ariaGoalName}`}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          )}

          {goal.kind === 'intention' && !goal.archived && (
            <button
              type="button"
              onClick={() => void toggleGoalDone(goal.id, { discreet: hidden })}
              aria-label={
                res.reached
                  ? `Desmarcar ${ariaGoalName} como alcançada`
                  : `Marcar ${ariaGoalName} como alcançada`
              }
              className={`min-h-[44px] px-3 rounded-xl text-xs font-medium border transition-colors mr-1 ${
                res.reached
                  ? 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  : 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 hover:bg-zinc-800 dark:hover:bg-zinc-200'
              }`}
            >
              {res.reached ? 'Desmarcar' : 'Marcar alcançada'}
            </button>
          )}

          <button
            type="button"
            onClick={() => onEdit(goal)}
            aria-label={`Editar ${ariaGoalName}`}
            title="Editar meta"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <Edit3 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => void toggleArchiveGoal(goal.id)}
            aria-label={goal.archived ? `Restaurar ${ariaGoalName}` : `Arquivar ${ariaGoalName}`}
            title={goal.archived ? 'Restaurar meta' : 'Arquivar meta'}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            {goal.archived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => onDelete(goal)}
            aria-label={`Excluir ${ariaGoalName}`}
            title="Excluir meta"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </article>
  );
};

export const GoalsView: React.FC<GoalsViewProps> = ({
  onOpenCreateGoal,
  onOpenEditGoal,
  onConfirmDeleteGoal
}) => {
  const { habits, logs, progress, slips } = useHabits();
  const { goals, activeGoals, archivedGoals, syncError } = useGoals();
  const [filter, setFilter] = useState<'active' | 'archived'>('active');

  const grouped = useMemo(() => {
    const today = new Date();
    const active: Goal[] = [];
    const done: Goal[] = [];
    const ended: Goal[] = [];
    for (const g of activeGoals) {
      const r = computeGoalProgress(g, habits, logs, progress, slips, today);
      if (r.group === 'done') done.push(g);
      else if (r.group === 'ended') ended.push(g);
      else active.push(g);
    }
    return { active, done, ended };
  }, [activeGoals, habits, logs, progress, slips]);

  const sections: { id: string; title: string; items: Goal[] }[] =
    filter === 'archived'
      ? [{ id: 'archived', title: 'Arquivadas', items: archivedGoals }]
      : [
          { id: 'active', title: 'Ativas', items: grouped.active },
          { id: 'done', title: 'Alcançadas', items: grouped.done },
          { id: 'ended', title: 'Encerradas', items: grouped.ended }
        ].filter((s) => s.items.length > 0);

  return (
    <div className="space-y-6">
      {/* Filtro e ação */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-medium">
          <button
            type="button"
            aria-pressed={filter === 'active'}
            onClick={() => setFilter('active')}
            className={`min-h-[44px] px-3 py-1.5 rounded-lg transition-colors ${
              filter === 'active'
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            Ativas ({activeGoals.length})
          </button>
          <button
            type="button"
            aria-pressed={filter === 'archived'}
            onClick={() => setFilter('archived')}
            className={`min-h-[44px] px-3 py-1.5 rounded-lg transition-colors ${
              filter === 'archived'
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            Arquivadas ({archivedGoals.length})
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenCreateGoal}
          className="flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>Criar Meta</span>
        </button>
      </div>

      {syncError && (
        <div
          role="alert"
          className="p-3 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/80 text-xs text-zinc-900 dark:text-zinc-100 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{syncError}</span>
        </div>
      )}

      {/* Estado vazio */}
      {filter === 'active' && activeGoals.length === 0 ? (
        <div className="p-8 sm:p-12 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-center space-y-3 bg-white dark:bg-zinc-900/40">
          <div className="w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mx-auto text-zinc-700 dark:text-zinc-300">
            <Target className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-sm mx-auto">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {goals.length === 0 ? 'Nenhuma meta criada ainda' : 'Nenhuma meta ativa no momento'}
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Metas conectam seus hábitos diários a objetivos maiores — como ler 12 livros no ano,
              treinar 150 min por semana ou manter uma intenção simples.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenCreateGoal}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Criar primeira meta</span>
          </button>
        </div>
      ) : filter === 'archived' && archivedGoals.length === 0 ? (
        <div className="p-8 sm:p-12 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-center space-y-2 bg-white dark:bg-zinc-900/40">
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Nenhuma meta arquivada.
          </p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Metas arquivadas ficam guardadas aqui sem poluir sua lista ativa.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {sections.map((section) => (
            <section key={section.id} className="space-y-3" aria-label={section.title}>
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                {section.title} ({section.items.length})
              </h3>
              <div className="space-y-2.5 lg:space-y-0 lg:grid lg:grid-cols-2 2xl:grid-cols-3 lg:gap-4">
                {section.items.map((g) => (
                  <GoalCard
                    key={g.id}
                    goal={g}
                    onEdit={onOpenEditGoal}
                    onDelete={onConfirmDeleteGoal}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
