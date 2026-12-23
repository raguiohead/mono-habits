import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { type Goal, type GoalCadence, type GoalKind } from '@/types/goal';
import { useHabits } from '@/context/HabitsContext';
import { useGoals } from '@/context/GoalsContext';
import { useDiscreet } from '@/context/SettingsContext';
import { ModalShell } from './ModalShell';
import {
  GOAL_KINDS,
  GOAL_KIND_DESCRIPTION,
  GOAL_KIND_LABEL,
  GOAL_NOTE_MAX,
  GOAL_TITLE_MAX,
  GOAL_UNIT_MAX,
  MAX_GOAL_TARGET,
  MIN_GOAL_TARGET,
  getGoalDateShortcuts,
  isAutomaticGoal
} from '@/lib/goals';
import { HIDDEN_LABEL } from '@/lib/discreet';

interface GoalModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialGoal?: Goal | null;
  initialHabitId?: string | null;
}

export const GoalModal: React.FC<GoalModalProps> = ({
  isOpen,
  onClose,
  initialGoal,
  initialHabitId
}) => {
  const { habits } = useHabits();
  const { createGoal, updateGoal } = useGoals();
  const { isHidden } = useDiscreet();

  const shortcuts = useMemo(() => getGoalDateShortcuts(new Date()), []);
  const defaultShortcut = shortcuts[0]; // "Este ano"

  const [title, setTitle] = useState(initialGoal?.title ?? '');
  const [note, setNote] = useState(initialGoal?.note ?? '');
  const [kind, setKind] = useState<GoalKind>(initialGoal?.kind ?? 'manual');
  const [habitId, setHabitId] = useState<string>(initialGoal?.habitId ?? initialHabitId ?? '');
  const [targetStr, setTargetStr] = useState<string>(
    initialGoal?.target !== undefined ? String(initialGoal.target) : '12'
  );
  const [unit, setUnit] = useState(initialGoal?.unit ?? '');
  const [cadence, setCadence] = useState<GoalCadence>(initialGoal?.cadence ?? 'total');
  const [startDate, setStartDate] = useState(initialGoal?.startDate ?? defaultShortcut.startDate);
  const [endDate, setEndDate] = useState(initialGoal?.endDate ?? defaultShortcut.endDate);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const isEditing = Boolean(initialGoal);
  const amountHabits = habits.filter((h) => Boolean(h.amountGoal));
  const selectableHabits = kind === 'habit-amount' ? amountHabits : habits;
  const requiresHabit = isAutomaticGoal({ kind });

  const handleKindChange = (nextKind: GoalKind) => {
    setKind(nextKind);
    setError(null);
    if (nextKind === 'habit-amount' && habitId && !amountHabits.some((h) => h.id === habitId)) {
      setHabitId('');
    }
    if (nextKind === 'habit-amount' && targetStr === '12') {
      setTargetStr('150');
    } else if (nextKind === 'habit-days' && cadence === 'week' && Number(targetStr) > 7) {
      setTargetStr('3');
    }
  };

  const applyShortcut = (start: string, end: string) => {
    setStartDate(start);
    setEndDate(end);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Digite um título para a meta.');
      return;
    }

    if (requiresHabit && !habitId) {
      setError(
        kind === 'habit-amount'
          ? 'Escolha um hábito com meta de quantidade ou tempo.'
          : 'Escolha um hábito para acompanhar automaticamente.'
      );
      return;
    }

    if (!startDate || !endDate || startDate > endDate) {
      setError('A data de início deve ser anterior ou igual à data de término.');
      return;
    }

    let parsedTarget: number | undefined;
    if (kind !== 'intention') {
      const n = Number(targetStr);
      if (!Number.isFinite(n) || n < MIN_GOAL_TARGET || n > MAX_GOAL_TARGET) {
        setError(`Informe um alvo entre ${MIN_GOAL_TARGET} e ${MAX_GOAL_TARGET}.`);
        return;
      }
      parsedTarget = Math.round(n);
    }

    setSaving(true);
    try {
      const payload = {
        title: cleanTitle.slice(0, GOAL_TITLE_MAX),
        note: note.trim().slice(0, GOAL_NOTE_MAX) || undefined,
        habitId: habitId || undefined,
        kind,
        target: parsedTarget,
        unit: kind === 'manual' ? unit.trim().slice(0, GOAL_UNIT_MAX) || undefined : undefined,
        cadence: requiresHabit ? cadence : undefined,
        startDate,
        endDate
      };

      if (initialGoal) {
        await updateGoal(initialGoal.id, payload);
      } else {
        await createGoal(payload);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      labelledBy="goal-modal-title"
      onClose={onClose}
      widthClass="sm:max-w-lg"
      scrollLayout="content"
    >
      <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-zinc-200 dark:border-zinc-800">
        <h2 id="goal-modal-title" className="text-sm font-semibold tracking-tight">
          {isEditing ? 'Editar Meta' : 'Nova Meta'}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* Título */}
          <div className="space-y-1.5">
            <label htmlFor="goal-title" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Título
            </label>
            <input
              id="goal-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={GOAL_TITLE_MAX}
              placeholder="Ex.: Um livro por mês"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl text-sm border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-50"
            />
          </div>

          {/* Tipo de meta */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Tipo de meta
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {GOAL_KINDS.map((k) => {
                const active = kind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleKindChange(k)}
                    className={`min-h-[44px] text-left p-3 rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
                      active
                        ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50'
                        : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 hover:border-zinc-400 dark:hover:border-zinc-600'
                    }`}
                  >
                    <span className="block text-xs font-semibold">{GOAL_KIND_LABEL[k]}</span>
                    <span
                      className={`block text-[11px] mt-0.5 leading-snug ${
                        active ? 'text-zinc-300 dark:text-zinc-600' : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {GOAL_KIND_DESCRIPTION[k]}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Hábito ligado */}
          <div className="space-y-1.5">
            <label htmlFor="goal-habit" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Hábito ligado {requiresHabit ? '(obrigatório)' : '(opcional)'}
            </label>
            <select
              id="goal-habit"
              value={habitId}
              onChange={(e) => setHabitId(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl text-sm border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-50"
            >
              <option value="">{requiresHabit ? 'Selecione um hábito...' : 'Sem vínculo'}</option>
              {selectableHabits.map((h) => (
                <option key={h.id} value={h.id}>
                  {isHidden(h) ? HIDDEN_LABEL : h.title}
                  {h.archived ? ' (arquivado)' : ''}
                </option>
              ))}
            </select>
            {kind === 'habit-amount' && amountHabits.length === 0 && (
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Nenhum hábito tem meta de quantidade ou tempo ainda. Configure um hábito com quantidade ou minutos primeiro.
              </p>
            )}
          </div>

          {/* Alvo e Unidade / Cadência (só para os tipos que usam) */}
          {kind !== 'intention' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="goal-target" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Alvo
                </label>
                <input
                  id="goal-target"
                  type="number"
                  inputMode="numeric"
                  min={MIN_GOAL_TARGET}
                  max={MAX_GOAL_TARGET}
                  value={targetStr}
                  onChange={(e) => setTargetStr(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-mono border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-50"
                />
              </div>

              {kind === 'manual' ? (
                <div className="space-y-1.5">
                  <label htmlFor="goal-unit" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Unidade (opcional)
                  </label>
                  <input
                    id="goal-unit"
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    maxLength={GOAL_UNIT_MAX}
                    placeholder="Ex.: livros, temas"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl text-sm border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-50"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Frequência do alvo
                  </span>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    <button
                      type="button"
                      aria-pressed={cadence === 'total'}
                      onClick={() => setCadence('total')}
                      className={`min-h-[44px] px-2 rounded-lg text-xs font-medium transition-colors ${
                        cadence === 'total'
                          ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      No total
                    </button>
                    <button
                      type="button"
                      aria-pressed={cadence === 'week'}
                      onClick={() => setCadence('week')}
                      className={`min-h-[44px] px-2 rounded-lg text-xs font-medium transition-colors ${
                        cadence === 'week'
                          ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      Por semana
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Prazo com atalhos */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Prazo
            </span>
            <div className="flex flex-wrap gap-1.5">
              {shortcuts.map((s) => {
                const active = startDate === s.startDate && endDate === s.endDate;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => applyShortcut(s.startDate, s.endDate)}
                    className={`min-h-[44px] px-3.5 rounded-full text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50'
                        : 'bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-600'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="space-y-1">
                <label htmlFor="goal-start" className="block text-[11px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  Início
                </label>
                <input
                  id="goal-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl text-xs font-mono border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-50"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="goal-end" className="block text-[11px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  Fim
                </label>
                <input
                  id="goal-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl text-xs font-mono border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-50"
                />
              </div>
            </div>
          </div>

          {/* Nota opcional */}
          <div className="space-y-1.5">
            <label htmlFor="goal-note" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Nota (opcional)
            </label>
            <input
              id="goal-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={GOAL_NOTE_MAX}
              placeholder="Algum lembrete ou contexto sobre esta meta"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl text-sm border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-50"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-zinc-950 dark:text-zinc-50 bg-zinc-100 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 rounded-xl px-3.5 py-2.5">
              {error}
            </p>
          )}
        </div>

        <div className="shrink-0 flex items-center justify-end gap-2 px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors disabled:opacity-50"
          >
            {saving ? 'Salvando...' : isEditing ? 'Salvar alterações' : 'Criar meta'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};
