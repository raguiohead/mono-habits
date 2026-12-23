import React, { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { DEFAULT_TASK_POMOS, MAX_TASK_POMOS, MIN_TASK_POMOS } from '@/lib/tasks';
import { type PomoTask } from '@/types/habit';

export interface TaskEditValues {
  title: string;
  estimatedPomos: number;
  notes: string;
  dueDate?: string;
  dueTime?: string;
}

interface TaskEditModalProps {
  task: PomoTask;
  onClose: () => void;
  onSave: (taskId: string, values: TaskEditValues) => Promise<void> | void;
}

export const TaskEditModal: React.FC<TaskEditModalProps> = ({ task, onClose, onSave }) => {
  const [editTitle, setEditTitle] = useState(task.title);
  const [editPomos, setEditPomos] = useState(task.estimatedPomos ?? DEFAULT_TASK_POMOS);
  const [editNotes, setEditNotes] = useState(task.notes || '');
  const [editDueDate, setEditDueDate] = useState(task.dueDate || '');
  const [editDueTime, setEditDueTime] = useState(task.dueTime || '');

  useEffect(() => {
    setEditTitle(task.title);
    setEditPomos(task.estimatedPomos ?? DEFAULT_TASK_POMOS);
    setEditNotes(task.notes || '');
    setEditDueDate(task.dueDate || '');
    setEditDueTime(task.dueTime || '');
  }, [task]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim()) return;
    await onSave(task.id, {
      title: editTitle.trim(),
      estimatedPomos: editPomos,
      notes: editNotes.trim(),
      dueDate: editDueDate || undefined,
      dueTime: editDueDate && editDueTime ? editDueTime : undefined
    });
    onClose();
  };

  return (
    <ModalShell labelledBy="edit-task-title" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <h3 id="edit-task-title" className="text-sm font-semibold tracking-tight">
          Editar Tarefa
        </h3>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
              Título
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-base sm:text-sm focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-50"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="edit-task-due-date"
                className="block text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1"
              >
                Data (opcional)
              </label>
              <input
                id="edit-task-due-date"
                type="date"
                value={editDueDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setEditDueDate(next);
                  if (!next) setEditDueTime('');
                }}
                className="w-full min-h-[44px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-base sm:text-sm font-mono focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-50"
              />
            </div>
            <div>
              <label
                htmlFor="edit-task-due-time"
                className="block text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1"
              >
                Horário
              </label>
              <input
                id="edit-task-due-time"
                type="time"
                value={editDueTime}
                disabled={!editDueDate}
                onChange={(e) => setEditDueTime(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-base sm:text-sm font-mono focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-50 disabled:opacity-40"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
              Estimativa de foco
            </label>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setEditPomos((p) => Math.max(MIN_TASK_POMOS, p - 1))}
                  disabled={editPomos <= MIN_TASK_POMOS}
                  className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-30"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="font-mono text-sm font-semibold tabular-nums px-2">
                  {editPomos} {editPomos === 1 ? 'pomo' : 'pomos'}
                </span>
                <button
                  type="button"
                  onClick={() => setEditPomos((p) => Math.min(MAX_TASK_POMOS, p + 1))}
                  disabled={editPomos >= MAX_TASK_POMOS}
                  className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-zinc-200 dark:hover:bg-zinc-800 disabled:opacity-30"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
              Anotações (opcional)
            </label>
            <textarea
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Detalhes ou passos desta tarefa..."
              className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-sm focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-50 resize-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!editTitle.trim()}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors disabled:opacity-40"
          >
            Salvar Alterações
          </button>
        </div>
      </form>
    </ModalShell>
  );
};
