import { type Habit } from '@/types/habit';

export interface ArchiveToastAction {
  label: string;
  onClick: () => void;
}

export interface RunToggleArchiveOptions {
  habitId: string;
  /** Estado alvo (true = arquivar, false = restaurar) */
  nextArchived: boolean;
  /** Aplica `archived` sobre a versão mais recente do hábito no estado local e retorna o hábito atualizado (ou null se não encontrado) */
  applyLocal: (habitId: string, archived: boolean) => Habit | null;
  /** Envio assíncrono para a nuvem (executado em segundo plano; nunca bloqueia o aviso local) */
  persistRemote?: (habit: Habit) => Promise<void>;
  /** Exibe o toast imediatamente */
  showToast: (message: string, action?: ArchiveToastAction) => void;
  /** Callback opcional para erros na nuvem */
  onRemoteError?: (err: unknown) => void;
}

/**
 * Alterna o arquivamento de forma otimista:
 * 1. Atualiza o estado local imediatamente sobre a versão mais recente do hábito.
 * 2. Dispara a gravação em nuvem em segundo plano, sem bloquear o toast.
 * 3. Ao arquivar, exibe toast com "Desfazer", que restaura `archived: false` sobre a
 *    versão atual do hábito (preservando edições feitas enquanto o toast estava visível).
 */
export function runToggleArchiveHabit(opts: RunToggleArchiveOptions): void {
  const { habitId, nextArchived, applyLocal, persistRemote, showToast, onRemoteError } = opts;

  const fireRemote = (updated: Habit | null) => {
    if (!updated || !persistRemote) return;
    void persistRemote(updated).catch((err) => {
      if (onRemoteError) onRemoteError(err);
      else console.error('Erro ao arquivar no Firestore:', err);
    });
  };

  const updated = applyLocal(habitId, nextArchived);
  fireRemote(updated);

  if (nextArchived) {
    let undone = false;
    showToast('Hábito arquivado.', {
      label: 'Desfazer',
      onClick: () => {
        if (undone) return;
        undone = true;
        const restored = applyLocal(habitId, false);
        fireRemote(restored);
        showToast('Hábito restaurado.');
      }
    });
  } else {
    showToast('Hábito restaurado.');
  }
}
