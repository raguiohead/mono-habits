import { Capacitor, registerPlugin } from '@capacitor/core';
import { normalizeQueue, type PendingCompletion } from './pendingCompletions';
import { type WidgetSnapshot } from './widgetSnapshot';

export interface HomeWidgetPlugin {
  setSnapshot(options: { json: string }): Promise<void>;
  drainCompletions(): Promise<{ items?: PendingCompletion[] }>;
}

export const HomeWidget = registerPlugin<HomeWidgetPlugin>('HomeWidget');

/**
 * Grava a foto atual dos hábitos no armazenamento nativo do widget Android.
 * Fora de plataforma nativa (web/PWA), não faz nada.
 */
export async function syncWidgetSnapshot(snapshot: WidgetSnapshot): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await HomeWidget.setSnapshot({ json: JSON.stringify(snapshot) });
  } catch (err) {
    console.warn('[Widget] Falha ao atualizar foto do widget:', err);
  }
}

/**
 * Lê e limpa a fila de check-ins feitos pelo widget Android.
 * Aplica normalização (remove itens inválidos, expirados > 36h e duplicados).
 * Fora de plataforma nativa (web/PWA), devolve lista vazia.
 */
export async function drainWidgetCompletions(now = Date.now()): Promise<PendingCompletion[]> {
  if (!Capacitor.isNativePlatform()) return [];
  try {
    const result = await HomeWidget.drainCompletions();
    return normalizeQueue(result?.items, now);
  } catch (err) {
    console.warn('[Widget] Falha ao drenar fila de conclusões do widget:', err);
    return [];
  }
}
