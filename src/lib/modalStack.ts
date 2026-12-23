export interface ModalStackHandle {
  isTop: () => boolean;
  remove: () => void;
}

export interface ModalStack {
  register: (onClose: () => void) => ModalStackHandle;
  closeTop: () => boolean;
  size: () => number;
}

/** Cria uma pilha LIFO de modais para garantir que Voltar/Esc fechem apenas a janela do topo. */
export function createModalStack(): ModalStack {
  let entries: { id: symbol; onClose: () => void }[] = [];

  const register = (onClose: () => void): ModalStackHandle => {
    const id = Symbol('modal');
    entries.push({ id, onClose });
    return {
      isTop: () => entries.length > 0 && entries[entries.length - 1].id === id,
      remove: () => {
        entries = entries.filter((entry) => entry.id !== id);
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

  return { register, closeTop, size };
}

export const modalStack = createModalStack();
