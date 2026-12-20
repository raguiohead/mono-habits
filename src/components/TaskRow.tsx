import React from 'react';
import { Check, Trash2, Edit2, ArrowUp, ArrowDown } from 'lucide-react';
import { type PomoTask } from '@/types/habit';
import { type TaskProgress } from '@/lib/tasks';
import { pluralize } from '@/lib/pluralize';

interface TaskRowProps {
  task: PomoTask;
  displayTitle: string;
  isDiscreet: boolean;
  progress: TaskProgress;
  /** Data e hora formatadas em caixa alta (ex.: "AMANHÃ · 19:00", "QUA 18/12") */
  due?: string;
  /** Tarefa com prazo já ultrapassado: exibida com borda tracejada (sem vermelho) */
  overdue?: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onToggleDone: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onEdit: () => void;
  onDelete: () => void;
  /** Empilha metadados e ações abaixo do título em colunas desktop mais estreitas */
  compact?: boolean;
}

export const TaskRow: React.FC<TaskRowProps> = ({
  task,
  displayTitle,
  isDiscreet,
  progress,
  due,
  overdue = false,
  canMoveUp,
  canMoveDown,
  onToggleDone,
  onMoveUp,
  onMoveDown,
  onEdit,
  onDelete,
  compact = false
}) => {
  return (
    <li
      data-testid="task-row"
      data-overdue={overdue ? 'true' : undefined}
      className={`p-3.5 sm:px-4 rounded-2xl border bg-white dark:bg-zinc-900/60 flex flex-col justify-between gap-3 text-xs transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-900 ${
        compact ? '' : 'sm:flex-row sm:items-center'
      } ${
        overdue
          ? 'border-dashed border-zinc-400 dark:border-zinc-600'
          : 'border-zinc-200 dark:border-zinc-800'
      }`}
    >
      <div className={`flex items-start gap-3 min-w-0 flex-1 ${compact ? '' : 'sm:items-center'}`}>
        <button
          type="button"
          onClick={onToggleDone}
          role="checkbox"
          aria-checked={task.done}
          aria-label={`Marcar "${displayTitle}" como concluída`}
          className={`relative w-5 h-5 rounded-md border border-zinc-300 dark:border-zinc-700 flex items-center justify-center shrink-0 mt-0.5 hover:border-zinc-950 dark:hover:border-zinc-50 transition-colors before:absolute before:-inset-3 before:content-[''] ${
            compact ? '' : 'sm:mt-0'
          }`}
        >
          {task.done && <Check className="w-3.5 h-3.5 text-zinc-950 dark:text-zinc-50" />}
        </button>

        <div className="min-w-0 flex-1">
          <p
            className="text-sm font-medium text-zinc-950 dark:text-zinc-50 truncate"
            title={displayTitle}
          >
            {displayTitle}
          </p>
          {due && (
            <p
              className={`font-mono text-[11px] uppercase tracking-wider tabular-nums mt-0.5 ${
                overdue
                  ? 'font-semibold text-zinc-800 dark:text-zinc-200'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
              title={overdue ? 'Tarefa atrasada' : undefined}
            >
              {due}
              {overdue && <span className="sr-only"> (atrasada)</span>}
            </p>
          )}
          {task.notes && !isDiscreet && (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-1 mt-0.5">
              {task.notes}
            </p>
          )}
        </div>
      </div>

      <div
        className={`flex items-center justify-between gap-3 shrink-0 pl-8 ${
          compact ? '' : 'sm:justify-end sm:pl-0'
        }`}
      >
        {/* Progresso visual (bolinhas) e contador */}
        <div className="flex items-center gap-2">
          <div
            className="flex items-center gap-1"
            aria-label={`Progresso: ${progress.done} de ${pluralize(progress.target, 'pomo', 'pomos')}`}
            title={`Progresso: ${progress.done} de ${pluralize(progress.target, 'pomo', 'pomos')}`}
          >
            {Array.from({ length: Math.min(progress.target, 8) }).map((_, i) => (
              <span
                key={i}
                className={`w-2 h-2 rounded-full ${
                  i < progress.done
                    ? 'bg-zinc-950 dark:bg-zinc-50'
                    : 'border border-zinc-300 dark:border-zinc-700'
                }`}
              />
            ))}
          </div>
          <span
            className={`font-mono text-[11px] tabular-nums ${
              progress.met
                ? 'font-bold text-zinc-950 dark:text-zinc-50'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            {progress.done}/{progress.target}
          </span>
        </div>

        {/* Ações: Reordenar, Editar, Excluir */}
        <div className="flex items-center gap-1 text-zinc-500 dark:text-zinc-400">
          <button
            type="button"
            onClick={onMoveUp}
            disabled={!canMoveUp}
            aria-label="Mover tarefa para cima"
            className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-20 transition-colors"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            disabled={!canMoveDown}
            aria-label="Mover tarefa para baixo"
            className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-20 transition-colors"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onEdit}
            aria-label="Editar tarefa"
            className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <Edit2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label="Excluir tarefa"
            className="w-7 h-7 rounded-lg flex items-center justify-center hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </li>
  );
};
