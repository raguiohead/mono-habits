import React from 'react';
import { X } from 'lucide-react';
import { BTN } from './settingsControls';

interface InlineNoticeProps {
  text: string;
  actionLabel: string;
  onAction: () => void;
  onDismiss: () => void;
  regionLabel?: string;
  dismissLabel?: string;
}

/**
 * Aviso em linha no topo da tela (espelha o componente InlineNotice do Doop):
 * borda de 1px, raio 2xl, texto, ação secundária e botão de fechar de 44px.
 */
export const InlineNotice: React.FC<InlineNoticeProps> = ({
  text,
  actionLabel,
  onAction,
  onDismiss,
  regionLabel = 'Aviso',
  dismissLabel = 'Dispensar aviso'
}) => {
  return (
    <div
      role="region"
      aria-label={regionLabel}
      className="flex items-center justify-between gap-2.5 pl-4 pr-3 py-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 shadow-xs"
    >
      <p className="min-w-0 flex-1 text-xs font-medium leading-snug text-zinc-950 dark:text-zinc-50">
        {text}
      </p>
      <div className="flex items-center gap-2 shrink-0">
        <button type="button" onClick={onAction} className={BTN}>
          {actionLabel}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel}
          className="w-11 h-11 shrink-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-950 dark:hover:text-zinc-50 transition-colors flex items-center justify-center"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
