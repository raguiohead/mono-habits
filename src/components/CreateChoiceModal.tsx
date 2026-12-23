import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckSquare, Layers, X } from 'lucide-react';
import { ModalShell } from './ModalShell';
import { QuickTaskInput } from './QuickTaskInput';

export type CreateSheetMode = 'choose' | 'task';

interface CreateChoiceModalProps {
  initialMode: CreateSheetMode;
  onClose: () => void;
  onSelectHabit: () => void;
}

/**
 * Sheet de criação acionado pelo botão central (+) da barra inferior ou pelos atalhos do app.
 * No modo 'choose', oferece "Tarefa" (captura rápida) e "Hábito" (modal de hábito atual).
 * No modo 'task', abre direto o campo de captura rápida com foco no teclado.
 */
export const CreateChoiceModal: React.FC<CreateChoiceModalProps> = ({
  initialMode,
  onClose,
  onSelectHabit
}) => {
  const [mode, setMode] = useState<CreateSheetMode>(initialMode);
  const prevModeRef = useRef<CreateSheetMode>(initialMode);
  const taskButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    const prev = prevModeRef.current;
    prevModeRef.current = mode;
    if (prev === mode) return;
    if (mode === 'choose') {
      taskButtonRef.current?.focus();
    }
  }, [mode]);

  const canGoBack = mode === 'task' && initialMode === 'choose';
  const handleBack = canGoBack ? () => setMode('choose') : undefined;

  const handleChooseHabit = () => {
    onClose();
    onSelectHabit();
  };

  return (
    <ModalShell labelledBy="create-choice-title" onClose={onClose} onBack={handleBack} widthClass="sm:max-w-md">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {canGoBack && (
              <button
                type="button"
                onClick={handleBack}
                aria-label="Voltar para opções de criação"
                className="w-9 h-9 -ml-2 rounded-xl flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h3 id="create-choice-title" className="text-sm font-semibold tracking-tight">
              {mode === 'task' ? 'Nova tarefa' : 'Criar'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-9 h-9 -mr-2 rounded-xl flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'choose' ? (
          <div className="grid grid-cols-1 gap-2.5">
            <button
              ref={taskButtonRef}
              type="button"
              onClick={() => setMode('task')}
              className="w-full min-h-[60px] p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 hover:border-zinc-950 dark:hover:border-zinc-200 transition-colors flex items-center gap-3.5 text-left"
            >
              <span className="w-10 h-10 rounded-xl bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 flex items-center justify-center shrink-0">
                <CheckSquare className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Tarefa
                </span>
                <span className="block text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Captura rápida com data, hora e pomos
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={handleChooseHabit}
              className="w-full min-h-[60px] p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 hover:border-zinc-950 dark:hover:border-zinc-200 transition-colors flex items-center gap-3.5 text-left"
            >
              <span className="w-10 h-10 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Hábito
                </span>
                <span className="block text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Criar hábito recorrente na rotina
                </span>
              </span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <QuickTaskInput
              autoFocus
              inputId="quick-capture-modal-input"
              onCreated={() => onClose()}
            />
            <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
              Entende datas (hoje, amanhã, sexta, 18/12), horários (19h, às 7) e pomos (2p).
            </p>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
