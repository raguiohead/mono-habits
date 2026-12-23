import { App } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { modalStack } from './modalStack';

let lockScreenCount = 0;

/** Marca a tela de bloqueio como ativa (retorna função para remover ao desmontar). */
export function registerLockScreenGuard(): () => void {
  lockScreenCount += 1;
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    lockScreenCount = Math.max(0, lockScreenCount - 1);
  };
}

export function isLockScreenActive(): boolean {
  return lockScreenCount > 0;
}

/**
 * Trata o botão "voltar" do Android:
 * - com tela de bloqueio ativa: minimiza o app sem fechar nem contornar nada;
 * - com janela aberta: fecha somente a do topo (mesmo onClose do Esc);
 * - sem janela aberta: minimiza o app (segundo plano), sem encerrar o processo.
 */
export function handleAndroidBackButton(
  stack: Pick<typeof modalStack, 'closeTop'> = modalStack,
  minimize: () => Promise<void> | void = () => App.minimizeApp(),
  isLocked: () => boolean = isLockScreenActive
): void {
  if (isLocked()) {
    void minimize();
    return;
  }
  if (!stack.closeTop()) {
    void minimize();
  }
}

/**
 * Monta o listener nativo do botão "voltar" do Android (apenas em plataforma nativa).
 * Retorna função de limpeza segura para React StrictMode e resolução assíncrona do addListener.
 */
export function mountAndroidBackButton(): () => void {
  if (!Capacitor.isNativePlatform()) {
    return () => undefined;
  }

  let cancelled = false;
  let listener: PluginListenerHandle | null = null;

  void App.addListener('backButton', () => {
    handleAndroidBackButton();
  }).then((handle) => {
    if (cancelled) {
      void handle.remove();
    } else {
      listener = handle;
    }
  });

  return () => {
    cancelled = true;
    if (listener) {
      void listener.remove();
      listener = null;
    }
  };
}
