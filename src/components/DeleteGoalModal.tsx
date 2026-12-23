import React from 'react';
import { type Goal } from '@/types/goal';
import { useDiscreet } from '@/context/SettingsContext';
import { useHabits } from '@/context/HabitsContext';
import { ModalShell } from './ModalShell';

interface DeleteGoalModalProps {
  goal: Goal | null;
  onClose: () => void;
  onConfirm: () => void;
}

export const DeleteGoalModal: React.FC<DeleteGoalModalProps> = ({
  goal,
  onClose,
  onConfirm
}) => {
  const { active: discreet, isHidden } = useDiscreet();
  const { habits } = useHabits();
  if (!goal) return null;

  const linkedHabit = goal.habitId ? habits.find((h) => h.id === goal.habitId) : undefined;
  const hideGoal = discreet || (linkedHabit ? isHidden(linkedHabit) : false);

  return (
    <ModalShell labelledBy="delete-goal-title" onClose={onClose} widthClass="sm:max-w-sm">
      <div className="space-y-4">
        <h3 id="delete-goal-title" className="text-sm font-semibold tracking-tight">
          Excluir Meta
        </h3>
        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
          {hideGoal ? (
            <>Tem certeza de que deseja excluir permanentemente esta meta?</>
          ) : (
            <>
              Tem certeza de que deseja excluir permanentemente a meta{' '}
              <strong className="text-zinc-950 dark:text-zinc-50">"{goal.title}"</strong>?
            </>
          )}{' '}
          Esta ação não poderá ser desfeita.
        </p>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
          >
            Excluir Definitivamente
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
