import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface QuickCapturePlugin {
  addListener(
    eventName: 'quickCapture',
    listenerFunc: (data: { capture?: boolean }) => void
  ): Promise<PluginListenerHandle>;
}

const QuickCapture = registerPlugin<QuickCapturePlugin>('QuickCapture');

/**
 * Verifica se a URL atual contém o parâmetro de atalho `?capture=1` (PWA)
 * e remove o parâmetro da barra de endereços sem recarregar a página.
 */
export function consumeUrlQuickCapture(): boolean {
  if (typeof window === 'undefined') return false;
  const url = new URL(window.location.href);
  if (url.searchParams.get('capture') !== '1') return false;
  url.searchParams.delete('capture');
  const nextSearch = url.searchParams.toString();
  const nextUrl = `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}${url.hash}`;
  window.history.replaceState(window.history.state, '', nextUrl);
  return true;
}

/**
 * Inscreve um callback para o atalho estático "Nova tarefa" no Android.
 * Retorna função de limpeza. No navegador web é um no-op seguro.
 */
export function listenNativeQuickCapture(onCapture: () => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  void QuickCapture.addListener('quickCapture', (data) => {
    if (!disposed && data?.capture !== false) {
      onCapture();
    }
  })
    .then((h) => {
      if (disposed) {
        void h.remove();
      } else {
        handle = h;
      }
    })
    .catch((err) => {
      console.warn('[QuickCapture] Falha ao registrar listener nativo:', err);
    });

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
    }
  };
}
