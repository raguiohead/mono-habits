export interface ModalStackHandle {
  isTop: () => boolean;
  setToastHost: (el: HTMLElement | null) => void;
  remove: () => void;
}

export interface ModalStack {
  register: (onClose: () => void, toastHost?: HTMLElement | null) => ModalStackHandle;
  closeTop: () => boolean;
  size: () => number;
  getTopToastHost: () => HTMLElement | null;
  subscribe: (listener: () => void) => () => void;
}

interface ModalStackEntry {
  id: symbol;
  onClose: () => void;
  toastHost: HTMLElement | null;
}

/** Cria uma pilha LIFO de modais para garantir que Voltar/Esc fechem apenas a janela do topo. */
export function createModalStack(): ModalStack {
  let entries: ModalStackEntry[] = [];
  const listeners = new Set<() => void>();

  const notify = () => {
    listeners.forEach((listener) => listener());
  };

  const register = (onClose: () => void, toastHost: HTMLElement | null = null): ModalStackHandle => {
    const id = Symbol('modal');
    const entry: ModalStackEntry = { id, onClose, toastHost };
    entries.push(entry);
    notify();
    return {
      isTop: () => entries.length > 0 && entries[entries.length - 1].id === id,
      setToastHost: (el: HTMLElement | null) => {
        if (entry.toastHost === el) return;
        entry.toastHost = el;
        notify();
      },
      remove: () => {
        const next = entries.filter((item) => item.id !== id);
        if (next.length === entries.length) return;
        entries = next;
        notify();
      }
    };
  };

  const closeTop = (): boolean => {
    const top = entries[entries.length - 1];
    if (!top) return false;
    top.onClose();
    return true;
  };

  const size = (): number => entries.length;

  const getTopToastHost = (): HTMLElement | null => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].toastHost) return entries[i].toastHost;
    }
    return null;
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return { register, closeTop, size, getTopToastHost, subscribe };
}

export const modalStack = createModalStack();
