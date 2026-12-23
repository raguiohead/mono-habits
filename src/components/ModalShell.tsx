import React, { useEffect, useRef } from 'react';
import { modalStack } from '@/lib/modalStack';

interface ModalShellProps {
  labelledBy: string;
  onClose: () => void;
  /** Ação opcional para Voltar/Esc quando há etapa interna (clique no fundo continua usando onClose) */
  onBack?: () => void;
  children: React.ReactNode;
  /** Classes de largura máxima do painel (padrão: max-w-md) */
  widthClass?: string;
  /** Posicionamento no celular: 'sheet' (padrão, bottom sheet < 640px) ou 'center' (sempre centralizado) */
  placement?: 'sheet' | 'center';
  /** 'panel' (padrão): todo o painel rola; 'content': o painel usa flex-col sem padding para cabeçalho/rodapé fixos */
  scrollLayout?: 'panel' | 'content';
}

/**
 * Casca de modal acessível: role="dialog", fecha com Esc ou clique no fundo,
 * prende o foco dentro do painel e o devolve ao elemento anterior ao fechar.
 * Bottom sheet em telas < 640px quando placement='sheet'.
 */
export const ModalShell: React.FC<ModalShellProps> = ({
  labelledBy,
  onClose,
  onBack,
  children,
  widthClass = 'sm:max-w-md',
  placement = 'sheet',
  scrollLayout = 'panel'
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const toastHostRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusables = () =>
      Array.from(
        panel?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      );
    if (!panel?.contains(document.activeElement)) {
      focusables()[0]?.focus();
    }

    const handleDismiss = () => (onBackRef.current ?? onCloseRef.current)();
    const stackHandle = modalStack.register(handleDismiss, toastHostRef.current);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!e.defaultPrevented && stackHandle.isTop()) {
          handleDismiss();
        }
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      stackHandle.remove();
      previous?.focus?.();
    };
  }, []);

  const centered = placement === 'center';
  const contentScroll = scrollLayout === 'content';

  return (
    <div
      className={
        centered
          ? 'fixed inset-0 z-50 flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-black/60 backdrop-blur-xs animate-fadeIn'
          : 'fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-fadeIn'
      }
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${widthClass} ${
          centered
            ? `rounded-3xl ${contentScroll ? 'flex flex-col overflow-hidden' : 'p-6 overflow-y-auto'} max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))]`
            : `rounded-t-3xl sm:rounded-3xl ${contentScroll ? 'flex flex-col overflow-hidden' : 'p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] overflow-y-auto'} max-h-[92dvh]`
        } border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#121215] text-zinc-950 dark:text-zinc-50 shadow-2xl`}
      >
        {children}
        {/* Portal do Toast dentro do diálogo para manter role="status" e ação no foco/árvore acessível */}
        <div ref={toastHostRef} data-modal-toast-host="" />
      </div>
    </div>
  );
};
