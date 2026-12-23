import React, { useEffect, useRef, useState } from 'react';
import { Check, Trash2, Edit2, ArrowUp, ArrowDown, MoreHorizontal } from 'lucide-react';
import { type PomoTask } from '@/types/habit';
import { type TaskProgress } from '@/lib/tasks';
import { modalStack } from '@/lib/modalStack';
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const stackHandle = modalStack.register(() => setMenuOpen(false));
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && stackHandle.isTop()) {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      stackHandle.remove();
    };
  }, [menuOpen]);

  return (
    <li
      data-testid="task-row"
      data-overdue={overdue ? 'true' : undefined}
      className={`p-3 sm:px-4 rounded-2xl border bg-white dark:bg-zinc-900/60 flex flex-col justify-between gap-2 text-xs transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-900 ${
        compact ? '' : 'sm:flex-row sm:items-center sm:gap-3'
      } ${
        overdue
          ? 'border-dashed border-zinc-400 dark:border-zinc-600'
          : 'border-zinc-200 dark:border-zinc-800'
      }`}
    >
      <div className={`flex items-start gap-1.5 min-w-0 flex-1 ${compact ? '' : 'sm:items-center sm:gap-2'}`}>
        <button
          type="button"
          onClick={onToggleDone}
          role="checkbox"
          aria-checked={task.done}
          aria-label={`Marcar "${displayTitle}" como concluída`}
          className={`w-11 h-11 -ml-2 -my-2 rounded-xl flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
            compact ? '' : 'sm:my-0'
          }`}
        >
          <span className="w-5 h-5 rounded-md border border-zinc-300 dark:border-zinc-700 flex items-center justify-center hover:border-zinc-950 dark:hover:border-zinc-50 transition-colors">
            {task.done && <Check className="w-3.5 h-3.5 text-zinc-950 dark:text-zinc-50" />}
          </span>
        </button>

        <div className="min-w-0 flex-1 pt-0.5 sm:pt-0">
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
        className={`flex items-center justify-between gap-2 shrink-0 pl-9 min-w-0 ${
          compact ? '' : 'sm:justify-end sm:pl-0 sm:gap-3'
        }`}
      >
        {/* Progresso visual (bolinhas) e contador */}
        <div className="flex items-center gap-2 min-w-0">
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

        {/* Ações mobile (< 640px): Editar e menu "Mais ações" com alvos de 44px */}
        <div ref={menuRef} className="relative flex items-center gap-1 text-zinc-500 dark:text-zinc-400 sm:hidden">
          <button
            type="button"
            onClick={onEdit}
            aria-label="Editar tarefa"
            className="w-11 h-11 rounded-xl flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
          >
            <Edit2 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Mais ações da tarefa"
            className="w-11 h-11 -mr-1.5 rounded-xl flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
          >
            <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label={`Ações para ${displayTitle}`}
              className="absolute right-0 bottom-full mb-1 z-30 min-w-[180px] p-1 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] shadow-xl space-y-0.5"
            >
              {canMoveUp && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onMoveUp();
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <ArrowUp className="w-4 h-4" aria-hidden="true" />
                  <span>Mover para cima</span>
                </button>
              )}
              {canMoveDown && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onMoveDown();
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <ArrowDown className="w-4 h-4" aria-hidden="true" />
                  <span>Mover para baixo</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete();
                }}
                className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>Excluir tarefa</span>
              </button>
            </div>
          )}
        </div>

        {/* Ações desktop (>= 640px): Reordenar (só quando há destino), Editar, Excluir */}
        <div className="hidden sm:flex items-center gap-1 text-zinc-500 dark:text-zinc-400">
          {canMoveUp && (
            <button
              type="button"
              onClick={onMoveUp}
              aria-label="Mover tarefa para cima"
              className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {canMoveDown && (
            <button
              type="button"
              onClick={onMoveDown}
              aria-label="Mover tarefa para baixo"
              className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            aria-label="Editar tarefa"
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label="Excluir tarefa"
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </li>
  );
};
