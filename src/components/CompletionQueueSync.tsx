import React, { useEffect, useRef } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { LocalNotifications, type ActionPerformed } from '@capacitor/local-notifications';
import { useHabits } from '@/context/HabitsContext';
import { QUEUE_MESSAGE_TYPE, drainCompletions } from '@/lib/completionQueue';
import {
  HABIT_REMINDER_BASE_ID,
  HABIT_REMINDER_MAX_DAYS,
  HABIT_REMINDER_MAX_HABITS
} from '@/lib/habitReminders';
import {
  HABIT_REMINDER_ACTION_TYPE_ID,
  HABIT_REMINDER_COMPLETE_ACTION_ID,
  ensureNativeHabitReminderActions
} from '@/lib/notifications';

const HABIT_REMINDER_END_ID = HABIT_REMINDER_BASE_ID + HABIT_REMINDER_MAX_DAYS * HABIT_REMINDER_MAX_HABITS;

/**
 * Aplica as conclusões feitas pelo botão "Marcar como feito" da notificação.
 * Na web, o Service Worker grava a fila em IndexedDB; aqui ela é lida (e esvaziada) quando o app
 * carrega, quando o SW avisa que chegou item novo e quando o app volta ao primeiro plano.
 * No app nativo (Android), escuta `localNotificationActionPerformed` do plugin LocalNotifications.
 */
export const CompletionQueueSync: React.FC = () => {
  const { initialLoaded, habits, completeHabit, showToast, setActiveTab } = useHabits();

  // Refs para os ouvintes sempre usarem os dados mais recentes sem reassinar a cada mudança
  const habitsRef = useRef(habits);
  habitsRef.current = habits;
  const completeRef = useRef(completeHabit);
  completeRef.current = completeHabit;
  const toastRef = useRef(showToast);
  toastRef.current = showToast;
  const setActiveTabRef = useRef(setActiveTab);
  setActiveTabRef.current = setActiveTab;
  const busyRef = useRef(false);

  useEffect(() => {
    if (!initialLoaded || typeof indexedDB === 'undefined') return;

    const apply = async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        const items = await drainCompletions();
        let applied = 0;
        for (const item of items) {
          // Ignora hábitos que foram excluídos desde que a notificação foi exibida
          if (!habitsRef.current.some((h) => h.id === item.habitId)) continue;
          if (await completeRef.current(item.habitId, item.dateKey)) applied++;
        }
        if (applied > 0) {
          toastRef.current(applied === 1 ? 'Hábito marcado como feito pela notificação.' : `${applied} hábitos marcados como feitos pela notificação.`);
        }
      } catch (err) {
        console.warn('[Notificação] Falha ao aplicar a fila de conclusões:', err);
      } finally {
        busyRef.current = false;
      }
    };

    void apply();

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === QUEUE_MESSAGE_TYPE) void apply();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void apply();
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onMessage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [initialLoaded]);

  // Caminho nativo (Android): ação "Marcar como feito" e toque na notificação de lembrete por hábito
  useEffect(() => {
    if (!initialLoaded || !Capacitor.isNativePlatform()) return;

    let active = true;
    let listenerHandle: PluginListenerHandle | null = null;

    const handleAction = async (event: ActionPerformed) => {
      const extra = (event.notification.extra ?? {}) as Record<string, unknown>;
      const habitId = typeof extra.habitId === 'string' ? extra.habitId : null;
      const dateKey = typeof extra.dateKey === 'string' ? extra.dateKey : null;

      if (event.actionId === HABIT_REMINDER_COMPLETE_ACTION_ID && habitId && dateKey) {
        if (!habitsRef.current.some((h) => h.id === habitId)) return;
        try {
          if (await completeRef.current(habitId, dateKey)) {
            toastRef.current('Hábito marcado como feito pela notificação.');
          }
        } catch (err) {
          console.warn('[Notificação] Falha ao concluir hábito pela notificação nativa:', err);
        }
        return;
      }

      const isHabitReminder =
        event.notification.actionTypeId === HABIT_REMINDER_ACTION_TYPE_ID ||
        habitId !== null ||
        (event.notification.id >= HABIT_REMINDER_BASE_ID && event.notification.id < HABIT_REMINDER_END_ID);

      if (event.actionId === 'tap' && isHabitReminder) {
        setActiveTabRef.current('today');
      }
    };

    void ensureNativeHabitReminderActions().catch(() => {});
    void LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      void handleAction(event);
    })
      .then((handle) => {
        if (active) {
          listenerHandle = handle;
        } else {
          void handle.remove();
        }
      })
      .catch((err) => {
        console.warn('[Notificação] Falha ao registrar ouvinte nativo:', err);
      });

    return () => {
      active = false;
      void listenerHandle?.remove();
    };
  }, [initialLoaded]);

  return null;
};
