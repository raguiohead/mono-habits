import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Clock, Plus, X } from 'lucide-react';
import { useTasks } from '@/context/TasksContext';
import { DEFAULT_TASK_POMOS } from '@/lib/tasks';
import {
  formatQuickDateChip,
  parseQuickTask,
  type QuickMatchKind
} from '@/lib/quickParse';
import { type PomoTask } from '@/types/habit';

interface QuickTaskInputProps {
  /** Foca automaticamente o campo ao montar (ex.: sheet de captura rápida e atalho) */
  autoFocus?: boolean;
  /** Callback opcional após criar a tarefa */
  onCreated?: (task: PomoTask) => void;
  /** ID opcional do input para associação de rótulo acessível */
  inputId?: string;
  /** Variante compacta para colunas estreitas no layout desktop */
  compact?: boolean;
}

export const QuickTaskInput: React.FC<QuickTaskInputProps> = ({
  autoFocus = false,
  onCreated,
  inputId,
  compact = false
}) => {
  const { createTask } = useTasks();
  const [text, setText] = useState('');
  const [ignoredKinds, setIgnoredKinds] = useState<QuickMatchKind[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!autoFocus) return;
    // Garante foco após animação/montagem do ModalShell
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [autoFocus]);

  const parsed = useMemo(
    () => parseQuickTask(text, new Date(), { ignore: ignoredKinds }),
    [text, ignoredKinds]
  );

  const handleChange = (next: string) => {
    setText(next);
    if (!next.trim() && ignoredKinds.length > 0) {
      setIgnoredKinds([]);
    }
  };

  const dismissKind = (kind: QuickMatchKind) => {
    setIgnoredKinds((prev) => (prev.includes(kind) ? prev : [...prev, kind]));
    inputRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const finalParsed = parseQuickTask(text, new Date(), { ignore: ignoredKinds });
    if (!finalParsed.title.trim()) return;

    setSubmitting(true);
    try {
      const created = await createTask(
        finalParsed.title,
        finalParsed.estimatedPomos ?? DEFAULT_TASK_POMOS,
        undefined,
        {
          dueDate: finalParsed.dueDate,
          dueTime: finalParsed.dueTime
        }
      );
      setText('');
      setIgnoredKinds([]);
      onCreated?.(created);
    } finally {
      setSubmitting(false);
    }
  };

  const now = new Date();
  const chips: { kind: QuickMatchKind; label: string; ariaLabel: string; icon?: React.ReactNode }[] = [];

  if (parsed.dueDate) {
    const label = formatQuickDateChip(parsed.dueDate, now);
    chips.push({
      kind: 'date',
      label,
      ariaLabel: `Descartar data reconhecida: ${label}`,
      icon: <Calendar className="w-3 h-3 shrink-0" />
    });
  }

  if (parsed.dueTime) {
    chips.push({
      kind: 'time',
      label: parsed.dueTime,
      ariaLabel: `Descartar horário reconhecido: ${parsed.dueTime}`,
      icon: <Clock className="w-3 h-3 shrink-0" />
    });
  }

  if (parsed.estimatedPomos !== undefined) {
    const label = `${parsed.estimatedPomos} ${parsed.estimatedPomos === 1 ? 'pomo' : 'pomos'}`;
    chips.push({
      kind: 'pomos',
      label,
      ariaLabel: `Descartar estimativa reconhecida: ${label}`
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5">
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          autoFocus={autoFocus}
          enterKeyHint="done"
          placeholder="Nova tarefa… ex.: revisar slides amanhã 9h"
          aria-label="Nova tarefa"
          value={text}
          onChange={(e) => handleChange(e.target.value)}
          maxLength={200}
          className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-base sm:text-sm text-zinc-950 dark:text-zinc-50 placeholder:text-zinc-500 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-950 dark:focus:border-zinc-50 transition-colors"
        />

        <button
          type="submit"
          disabled={!text.trim() || submitting}
          aria-label="Adicionar tarefa"
          className={`min-w-[44px] min-h-[44px] rounded-xl bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 text-xs font-medium flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0 ${
            compact ? 'px-3 2xl:px-4' : 'px-3.5 sm:px-4'
          }`}
        >
          <Plus className="w-4 h-4" />
          <span className={compact ? 'hidden 2xl:inline' : 'hidden sm:inline'}>Adicionar</span>
        </button>
      </div>

      {chips.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          aria-label="Informações reconhecidas da tarefa"
        >
          {chips.map((chip) => (
            <button
              key={chip.kind}
              type="button"
              onClick={() => dismissKind(chip.kind)}
              aria-label={chip.ariaLabel}
              title="Tocar para descartar reconhecimento"
              className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-full text-[11px] font-mono border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/80 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
            >
              {chip.icon}
              <span>{chip.label}</span>
              <X className="w-3 h-3 text-zinc-500 dark:text-zinc-400" />
            </button>
          ))}
        </div>
      )}
    </form>
  );
};
