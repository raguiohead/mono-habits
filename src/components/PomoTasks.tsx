import React, { useState } from 'react';
import {
  Check,
  Trash2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import { useTasks } from '@/context/TasksContext';
import { useHabits } from '@/context/HabitsContext';
import { useSettings, useDiscreet } from '@/context/SettingsContext';
import {
  formatTaskDue,
  isTaskOverdue,
  taskProgress
} from '@/lib/tasks';
import { ModalShell } from './ModalShell';
import { QuickTaskInput } from './QuickTaskInput';
import { TaskRow } from './TaskRow';
import { TaskEditModal } from './TaskEditModal';
import { type PomoTask } from '@/types/habit';
import { formatFractionUnit } from '@/lib/pluralize';

const sameOrderGroup = (a: PomoTask, b: PomoTask): boolean =>
  (a.dueDate || '') === (b.dueDate || '') && (a.dueTime || '') === (b.dueTime || '');

interface PomoTasksProps {
  /** Variante compacta para colunas estreitas no Foco Diário desktop */
  compact?: boolean;
  /** ID do campo de captura rápida */
  inputId?: string;
}

export const PomoTasks: React.FC<PomoTasksProps> = ({
  compact = false,
  inputId = 'pomo-quick-task-input'
}) => {
  const {
    activeTasks,
    completedTasks,
    updateTask,
    deleteTask,
    toggleTaskDone,
    reorderTasks,
    isSyncingGoogle,
    needsGoogleReconnect,
    syncWithGoogle,
    reconnectGoogleTasks
  } = useTasks();
  const { pomoSessions } = useHabits();
  const { settings } = useSettings();
  const { active: isDiscreet } = useDiscreet();

  // Expansão de concluídas
  const [showCompleted, setShowCompleted] = useState(false);

  // Modais de edição e exclusão
  const [editingTask, setEditingTask] = useState<PomoTask | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<PomoTask | null>(null);

  const displayTaskTitle = (task: PomoTask) =>
    isDiscreet ? '••••• (Tarefa)' : task.title;

  const handleMove = async (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= activeTasks.length) return;
    if (!sameOrderGroup(activeTasks[index], activeTasks[targetIndex])) return;

    const copy = [...activeTasks];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIndex, 0, moved);

    await reorderTasks(copy.map((t) => t.id));
  };

  const handleConfirmDelete = async () => {
    if (!taskToDelete) return;
    await deleteTask(taskToDelete.id);
    setTaskToDelete(null);
  };

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 min-h-[20px]">
        <h3 className="text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
          Tarefas ({activeTasks.length})
        </h3>

        {settings.googleTasks &&
          (needsGoogleReconnect && !isSyncingGoogle ? (
            <button
              type="button"
              onClick={() => void reconnectGoogleTasks()}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono text-amber-700 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/30 hover:bg-amber-100/80 dark:hover:bg-amber-900/40 transition-colors"
              title={`Lista ${settings.googleTasks.listTitle} conectada. Toque para reconectar e sincronizar.`}
            >
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span>Sincronização pausada · Reconectar</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => syncWithGoogle({ interactive: false })}
              disabled={isSyncingGoogle}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50 border border-zinc-200 dark:border-zinc-800 bg-white/50 dark:bg-zinc-900/50 transition-colors"
              title={`Sincronizar com lista ${settings.googleTasks.listTitle}`}
            >
              <RefreshCw className={`w-3 h-3 ${isSyncingGoogle ? 'animate-spin text-zinc-950 dark:text-zinc-50' : ''}`} />
              <span>{isSyncingGoogle ? 'Sincronizando...' : 'Google Tasks'}</span>
            </button>
          ))}
      </div>

      {/* Campo de Captura Rápida */}
      <div className="p-3 sm:p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 shadow-xs">
        <QuickTaskInput inputId={inputId} compact={compact} />
      </div>

      {/* Lista de Tarefas Ativas */}
      {activeTasks.length === 0 ? (
        <p className="text-xs text-zinc-500 dark:text-zinc-400 py-6 text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl">
          Nenhuma tarefa pendente. Crie uma tarefa com data, hora ou pomos para acompanhar o progresso.
        </p>
      ) : (
        <ul className="space-y-2">
          {activeTasks.map((task, idx) => {
            const now = new Date();
            const prog = taskProgress(task, pomoSessions);
            const due = task.dueDate ? formatTaskDue(task.dueDate, task.dueTime, now) : undefined;
            const overdue = isTaskOverdue(task, now);
            const canMoveUp = idx > 0 && sameOrderGroup(task, activeTasks[idx - 1]);
            const canMoveDown =
              idx < activeTasks.length - 1 && sameOrderGroup(task, activeTasks[idx + 1]);

            return (
              <TaskRow
                key={task.id}
                task={task}
                displayTitle={displayTaskTitle(task)}
                isDiscreet={isDiscreet}
                progress={prog}
                due={due}
                overdue={overdue}
                canMoveUp={canMoveUp}
                canMoveDown={canMoveDown}
                onToggleDone={() => toggleTaskDone(task.id)}
                onMoveUp={() => handleMove(idx, 'up')}
                onMoveDown={() => handleMove(idx, 'down')}
                onEdit={() => setEditingTask(task)}
                onDelete={() => setTaskToDelete(task)}
                compact={compact}
              />
            );
          })}
        </ul>
      )}

      {/* Tarefas Concluídas */}
      {completedTasks.length > 0 && (
        <div className="space-y-2 pt-2">
          <button
            type="button"
            onClick={() => setShowCompleted((prev) => !prev)}
            className="flex items-center gap-1.5 text-xs font-mono text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors"
          >
            {showCompleted ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>Concluídas ({completedTasks.length})</span>
          </button>

          {showCompleted && (
            <ul className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white/60 dark:bg-zinc-900/40 divide-y divide-zinc-100 dark:divide-zinc-800/60 overflow-hidden">
              {completedTasks.map((task) => {
                const prog = taskProgress(task, pomoSessions);
                return (
                  <li
                    key={task.id}
                    className="p-3 sm:px-4 flex items-center justify-between gap-3 text-xs opacity-75 hover:opacity-100 transition-opacity"
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => toggleTaskDone(task.id)}
                        role="checkbox"
                        aria-checked={true}
                        aria-label={`Reabrir tarefa "${displayTaskTitle(task)}"`}
                        className="w-11 h-11 -ml-2 -my-2 rounded-xl flex items-center justify-center shrink-0"
                      >
                        <span className="w-5 h-5 rounded-md bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 flex items-center justify-center">
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      </button>
                      <span className="text-sm line-through text-zinc-500 dark:text-zinc-400 truncate">
                        {displayTaskTitle(task)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {formatFractionUnit(prog.done, prog.target, 'pomo', 'pomos')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setTaskToDelete(task)}
                        aria-label="Excluir tarefa concluída"
                        className="w-11 h-11 -mr-2 -my-2 rounded-xl flex items-center justify-center text-zinc-400 hover:text-red-500 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Modal de Edição de Tarefa */}
      {editingTask && (
        <TaskEditModal
          task={editingTask}
          onClose={() => setEditingTask(null)}
          onSave={updateTask}
        />
      )}

      {/* Modal de Exclusão */}
      {taskToDelete && (
        <ModalShell labelledBy="delete-task-title" onClose={() => setTaskToDelete(null)} widthClass="sm:max-w-sm">
          <div className="space-y-4">
            <h3 id="delete-task-title" className="text-sm font-semibold tracking-tight">
              Excluir Tarefa
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Tem certeza de que deseja excluir a tarefa{' '}
              <strong className="text-zinc-950 dark:text-zinc-50">
                "{displayTaskTitle(taskToDelete)}"
              </strong>
              ? O histórico de sessões focado nela continuará registrado.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTaskToDelete(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
              >
                Excluir
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
};
