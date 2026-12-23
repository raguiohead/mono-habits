import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Edit3, Archive, RotateCcw, Trash2, Eye, EyeOff, Bell } from 'lucide-react';
import { useHabits } from '@/context/HabitsContext';
import { HabitIcon } from './HabitIcon';
import { HabitCover } from './HabitCover';
import { GoalsView } from './GoalsView';
import { type Goal } from '@/types/goal';
import { formatFrequency } from '@/hooks/useHabitDayState';
import { type Habit } from '@/types/habit';
import { useDiscreet } from '@/context/SettingsContext';
import { hideTitleButtonLabel } from '@/lib/discreet';
import { MILESTONES, getHabitMilestones } from '@/lib/milestones';
import { categoryKey, getCategoryCounts } from '@/lib/categories';
import { hasWeeklyTarget, targetForWeek, weekStartKey } from '@/lib/weekly';
import { isValidTime } from '@/lib/settings';

interface ManageHabitsProps {
  onOpenCreateModal: () => void;
  onOpenEditModal: (habit: Habit) => void;
  onOpenHabitDetail: (habitId: string) => void;
  onConfirmDelete: (habit: Habit) => void;
  onOpenCreateGoal: () => void;
  onOpenEditGoal: (goal: Goal) => void;
  onConfirmDeleteGoal: (goal: Goal) => void;
}

/** Marcos de ofensiva: preenchidos = atingidos, contornados = faltantes */
const MilestoneRow: React.FC<{ habit: Habit }> = ({ habit }) => {
  const { logs, graces, slips } = useHabits();
  const { reached } = getHabitMilestones(habit, logs, new Date(), graces, slips);
  return (
    <div className="flex items-center gap-1 mt-1.5" aria-label={`Marcos atingidos: ${reached.join(', ') || 'nenhum'}`}>
      {MILESTONES.map((m) => (
        <span
          key={m}
          className={`text-[10px] font-mono leading-none px-1.5 py-1 rounded border ${
            reached.includes(m)
              ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
              : 'border-zinc-300 dark:border-zinc-700 text-zinc-400 dark:text-zinc-600'
          }`}
        >
          {m}
        </span>
      ))}
    </div>
  );
};

export const ManageHabits: React.FC<ManageHabitsProps> = ({
  onOpenCreateModal,
  onOpenEditModal,
  onOpenHabitDetail,
  onConfirmDelete,
  onOpenCreateGoal,
  onOpenEditGoal,
  onConfirmDeleteGoal
}) => {
  const { habits, toggleArchiveHabit, toggleHideTitle } = useHabits();
  const { active: discreet, isHidden } = useDiscreet();
  const [section, setSection] = useState<'habits' | 'goals'>('habits');
  const [filter, setFilter] = useState<'active' | 'archived'>('active');

  // Filtro de categoria (somente sessão; null = "Todas")
  const [category, setCategory] = useState<string | null>(null);
  const chipsRef = useRef<HTMLDivElement>(null);

  const tabHabits = useMemo(
    () => habits.filter((h) => (filter === 'active' ? !h.archived : h.archived)),
    [habits, filter]
  );
  const categories = useMemo(() => getCategoryCounts(tabHabits), [tabHabits]);

  // Categoria selecionada deixou de existir na aba atual: volta para "Todas"
  useEffect(() => {
    if (category !== null && !categories.some((c) => c.key === category)) {
      setCategory(null);
    }
  }, [categories, category]);

  const activeCategory = categories.some((c) => c.key === category) ? category : null;
  const filteredHabits =
    activeCategory === null ? tabHabits : tabHabits.filter((h) => categoryKey(h.category) === activeCategory);

  const chipOptions: { key: string | null; label: string; count: number }[] = [
    { key: null, label: 'Todas', count: tabHabits.length },
    ...categories,
  ];

  const onChipKeyDown = (e: React.KeyboardEvent, index: number) => {
    const last = chipOptions.length - 1;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = index === last ? 0 : index + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = index === 0 ? last : index - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    if (next < 0) return;
    e.preventDefault();
    setCategory(chipOptions[next].key);
    chipsRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  // Meta semanal vigente (ou a mais recente, se a vigente ainda não começou)
  const weeklyLabel = (habit: Habit) => {
    const target = targetForWeek(habit, weekStartKey(new Date())) ?? habit.weeklyTarget ?? 0;
    return `${target}x por semana`;
  };

  return (
    <div className="space-y-6">
      {/* Seletor Hábitos | Metas */}
      <div
        role="group"
        aria-label="Seção de hábitos e metas"
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-medium"
      >
        <button
          type="button"
          aria-pressed={section === 'habits'}
          onClick={() => setSection('habits')}
          className={`min-h-[44px] px-4 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
            section === 'habits'
              ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
          }`}
        >
          Hábitos
        </button>
        <button
          type="button"
          aria-pressed={section === 'goals'}
          onClick={() => setSection('goals')}
          className={`min-h-[44px] px-4 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
            section === 'goals'
              ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
          }`}
        >
          Metas
        </button>
      </div>

      {section === 'goals' ? (
        <GoalsView
          onOpenCreateGoal={onOpenCreateGoal}
          onOpenEditGoal={onOpenEditGoal}
          onConfirmDeleteGoal={onConfirmDeleteGoal}
        />
      ) : (
        <>
      {/* Controles de Topo & Filtros */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-medium">
          <button
            onClick={() => setFilter('active')}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              filter === 'active'
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            Ativos ({habits.filter((h) => !h.archived).length})
          </button>
          <button
            onClick={() => setFilter('archived')}
            className={`px-3 py-1.5 rounded-lg transition-colors ${
              filter === 'archived'
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            Arquivados ({habits.filter((h) => h.archived).length})
          </button>
        </div>

        <button
          onClick={onOpenCreateModal}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>Criar Hábito</span>
        </button>
      </div>

      {/* Filtro por categoria */}
      {categories.length > 0 && (
        <div
          ref={chipsRef}
          role="radiogroup"
          aria-label="Filtrar por categoria"
          className="-mx-4 px-4 sm:mx-0 sm:px-0 flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-wrap lg:overflow-visible"
        >
          {chipOptions.map((opt, i) => {
            const selected = opt.key === activeCategory;
            return (
              <button
                key={opt.key ?? '__all'}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setCategory(opt.key)}
                onKeyDown={(e) => onChipKeyDown(e, i)}
                className={`shrink-0 min-h-[44px] px-3.5 rounded-full border text-xs font-medium whitespace-nowrap transition-colors ${
                  selected
                    ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 font-semibold'
                    : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                {opt.label} <span className="font-mono opacity-70">({opt.count})</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Lista de Hábitos */}
      {filteredHabits.length === 0 && activeCategory !== null ? (
        <div className="p-8 sm:p-12 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-center space-y-3 bg-white dark:bg-zinc-900/40">
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Nenhum hábito nesta categoria.</p>
          <button
            type="button"
            onClick={() => setCategory(null)}
            className="min-h-[44px] px-4 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            Limpar filtro
          </button>
        </div>
      ) : filteredHabits.length === 0 ? (
        <div className="p-8 sm:p-12 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-center space-y-2 bg-white dark:bg-zinc-900/40">
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {filter === 'active' ? 'Nenhum hábito ativo no momento.' : 'Nenhum hábito arquivado.'}
          </p>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            {filter === 'active'
              ? 'Clique no botão acima para adicionar seu primeiro hábito.'
              : 'Hábitos arquivados deixam de aparecer no foco diário sem perder o histórico.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5 lg:space-y-0 lg:grid lg:grid-cols-2 2xl:grid-cols-3 lg:gap-4">
          {filteredHabits.map((habit) => {
            const hidden = isHidden(habit);
            return (
            <div
              key={habit.id}
              data-testid="manage-habit-card"
              onClick={() => onOpenHabitDetail(habit.id)}
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-stretch lg:justify-between p-3.5 sm:p-4 lg:p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors shadow-xs gap-2 sm:gap-3 lg:gap-4 cursor-pointer"
            >
              <div data-testid="manage-habit-info" className="flex items-center gap-3.5 min-w-0">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60 text-zinc-700 dark:text-zinc-300">
                  {habit.cover ? (
                    <HabitCover cover={habit.cover} aspectRatio={1} scale={0.4} className="w-full h-full" />
                  ) : (
                    <HabitIcon iconKey={habit.icon} className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenHabitDetail(habit.id);
                    }}
                    aria-label={`Ver detalhes de ${hidden ? 'hábito oculto' : habit.title}`}
                    className="block max-w-full text-left text-sm font-medium tracking-tight truncate text-zinc-900 dark:text-zinc-100 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
                  >
                    {hidden ? (
                      <span className="font-mono tracking-widest text-xs opacity-60" aria-hidden="true">•••••••••••</span>
                    ) : (
                      habit.title
                    )}
                  </button>
                  {habit.description && !hidden && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-1 mt-0.5">{habit.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                      {habit.category}
                    </span>
                    <span className="text-[10px] text-zinc-400 dark:text-zinc-600">•</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-600 dark:text-zinc-400 min-w-0">
                      <span className="truncate">
                        {habit.kind === 'avoid' ? 'Evitar · ' : ''}
                        {hasWeeklyTarget(habit) ? weeklyLabel(habit) : formatFrequency(habit.frequency)}
                      </span>
                      {habit.kind !== 'avoid' && isValidTime(habit.reminderTime) && (
                        <span
                          className="inline-flex items-center gap-1 shrink-0 tabular-nums"
                          aria-label={`Lembrete às ${habit.reminderTime}`}
                        >
                          <span aria-hidden="true">·</span>
                          <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{habit.reminderTime}</span>
                        </span>
                      )}
                    </span>
                  </div>
                  <MilestoneRow habit={habit} />
                </div>
              </div>

              {/* Ações: no celular ficam numa linha própria para não espremer o nome */}
              <div className="flex items-center justify-end gap-1 shrink-0 lg:pt-3 lg:border-t lg:border-zinc-100 dark:lg:border-zinc-800/80">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleHideTitle(habit);
                  }}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  aria-label={hideTitleButtonLabel(habit, discreet)}
                  title={hideTitleButtonLabel(habit, discreet)}
                >
                  {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenEditModal(habit);
                  }}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  aria-label="Editar dados do hábito"
                  title="Editar dados do hábito"
                >
                  <Edit3 className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleArchiveHabit(habit);
                  }}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  aria-label={habit.archived ? 'Restaurar hábito' : 'Arquivar hábito'}
                  title={habit.archived ? 'Restaurar hábito' : 'Arquivar hábito'}
                >
                  {habit.archived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onConfirmDelete(habit);
                  }}
                  className="min-w-[44px] min-h-[44px] ml-1.5 flex items-center justify-center rounded-xl text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  aria-label="Excluir permanentemente"
                  title="Excluir permanentemente"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
};
