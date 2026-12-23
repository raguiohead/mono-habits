import React, { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2 } from 'lucide-react';
import { useHabits } from '@/context/HabitsContext';
import { modalStack } from '@/lib/modalStack';

export const Toast: React.FC = () => {
  const { toastMessage, toastAction } = useHabits();
  const modalToastHost = useSyncExternalStore(
    modalStack.subscribe,
    modalStack.getTopToastHost,
    () => null
  );

  if (!toastMessage) return null;

  const positionClass = modalToastHost
    ? 'top-[calc(0.75rem+env(safe-area-inset-top,0px))] left-4 right-4 sm:left-auto sm:right-6 sm:max-w-sm'
    : 'bottom-20 md:bottom-6 right-4 sm:right-6';

  const node = (
    <aside
      role="status"
      aria-live="polite"
      aria-label="Notificações"
      data-in-modal={modalToastHost ? 'true' : undefined}
      className={`fixed ${positionClass} z-[70] flex items-center gap-2.5 px-4 py-3 rounded-2xl border text-xs font-medium shadow-xl transition-all animate-bounceIn bg-zinc-950 text-zinc-50 border-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-200`}
    >
      <CheckCircle2 className="w-4 h-4 shrink-0 text-zinc-400 dark:text-zinc-600" />
      <span className="min-w-0 flex-1">{toastMessage}</span>
      {toastAction && (
        <button
          type="button"
          onClick={() => {
            toastAction.onClick();
          }}
          className="relative ml-1 shrink-0 font-mono underline underline-offset-2 hover:opacity-80 before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']"
        >
          {toastAction.label}
        </button>
      )}
    </aside>
  );

  return modalToastHost ? createPortal(node, modalToastHost) : node;
};
