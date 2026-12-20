import React from 'react';
import { ModalShell } from './ModalShell';

interface ClearPomoHistoryModalProps {
  open: boolean;
  sessionCount: number;
  onClose: () => void;
  onConfirm: () => void;
}

export const ClearPomoHistoryModal: React.FC<ClearPomoHistoryModalProps> = ({
  open,
  sessionCount,
  onClose,
  onConfirm
}) => {
  if (!open) return null;

  const countLabel = sessionCount === 1 ? '1 sessão do Pomo será removida' : `Todas as ${sessionCount} sessões do Pomo serão removidas`;

  return (
    <ModalShell labelledBy="clear-pomo-history-title" onClose={onClose} widthClass="sm:max-w-sm">
      <div className="space-y-4">
        <h3 id="clear-pomo-history-title" className="text-sm font-semibold tracking-tight">
          Limpar histórico do Pomo
        </h3>
        <div className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
          <p>
            <strong className="text-zinc-950 dark:text-zinc-50">{countLabel}</strong> deste aparelho e da nuvem (se conectado).
          </p>
          <p>Os números abaixo voltam a zero:</p>
          <ul className="list-disc pl-4 space-y-1">
            <li>Resumo do dia (Focos hoje, Tempo focado e Interrompidas)</li>
            <li>Progresso das metas de Pomo dos hábitos</li>
            <li>Progresso de pomos das tarefas</li>
            <li>Estatísticas de foco no resumo anual (Wrapped)</li>
          </ul>
          <p>Um Pomo em andamento não é afetado.</p>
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
            type="button"
            onClick={onConfirm}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
          >
            Limpar histórico
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
