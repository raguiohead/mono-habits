import React from 'react';
import { useEffect } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useHabits } from '@/context/HabitsContext';
import { useSettings } from '@/context/SettingsContext';
import { useAppLock } from '@/context/LockContext';
import {
  getHabitRemindersSent,
  getLastReminderKey,
  getScheduledTodayReminder,
  setHabitRemindersSent,
  setLastReminderKey,
  setScheduledTodayReminder
} from '@/lib/storage';
import {
  EXACT_ALARM_CHANGED_EVENT,
  cancelNativeHabitReminders,
  cancelNativeReminders,
  removeDeliveredTodayReminder,
  scheduleNativeHabitReminders,
  scheduleNativeReminders,
  showSystemNotification
} from '@/lib/notifications';
import { buildNativeReminderPlan, isValidTime, shouldSendReminder } from '@/lib/settings';
import { buildHabitReminderPlan, getDueWebHabitReminders } from '@/lib/habitReminders';
import { isDiscreetNow } from '@/lib/discreet';
import { getHabitsForDate } from '@/lib/analytics';
import { isDueOn } from '@/lib/weekly';
import { getGoalLock } from '@/lib/pomoGoals';
import { addDays, toDateKey } from '@/lib/dateUtils';
import { buildWeeklySummary } from '@/lib/weeklySummary';

/**
 * Lembrete diário de hábitos pendentes.
 * Na web (sem servidor de push), o aviso é disparado enquanto o app está aberto (inclusive em segundo
 * plano / PWA instalado). No app Android nativo, os lembretes dos próximos 7 dias são agendados com
 * antecedência via LocalNotifications (allowWhileIdle), funcionando mesmo com o app fechado.
 * Não inclui nomes de hábitos, respeitando o Modo Discreto.
 * O botão "Marcar como feito" (apenas web/SW) é tratado pelo Service Worker (src/sw.ts) e aplicado por CompletionQueueSync.
 */
export const ReminderScheduler: React.FC = () => {
  const { activeHabits, logs, slips, pomoSessions, initialLoaded } = useHabits();
  const { settings, discreet } = useSettings();
  const { enabled: lockEnabled } = useAppLock();

  // Caminho nativo (Android): reagenda lembretes globais e individuais dos próximos 7 dias sem depender de pomoSessions
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !initialLoaded) return;

    const syncNative = () => {
      const now = new Date();

      if (!settings.reminderEnabled) {
        setScheduledTodayReminder(null);
        void cancelNativeReminders();
      } else {
        const plan = buildNativeReminderPlan({
          now,
          reminderEnabled: settings.reminderEnabled,
          reminderTime: settings.reminderTime,
          weeklySummaryInReminder: settings.weeklySummaryInReminder,
          lastSentKey: getLastReminderKey(),
          scheduledToday: getScheduledTodayReminder(),
          habits: activeHabits,
          logs,
          slips
        });
        if (plan.markSentKey) {
          setLastReminderKey(plan.markSentKey);
        }
        setScheduledTodayReminder(plan.nextScheduledToday);
        if (plan.clearDeliveredToday) {
          void removeDeliveredTodayReminder();
        }
        if (plan.immediate) {
          void showSystemNotification('MONO // HABITS', plan.immediate.body, 'daily-reminder');
        }
        void scheduleNativeReminders(plan.scheduled);
      }

      const habitPlan = buildHabitReminderPlan({
        now,
        habits: activeHabits,
        logs,
        slips,
        isDiscreetAt: (at) => lockEnabled || isDiscreetNow(settings, at)
      });
      if (habitPlan.length === 0) {
        void cancelNativeHabitReminders();
      } else {
        void scheduleNativeHabitReminders(habitPlan);
      }
    };

    syncNative();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNative();
      }
    };
    let disposed = false;
    let appStateHandle: { remove: () => Promise<void> } | null = null;
    void App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) syncNative();
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          appStateHandle = handle;
        }
      })
      .catch(() => {
        /* ignora se o listener não estiver disponível */
      });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(EXACT_ALARM_CHANGED_EVENT, syncNative);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(EXACT_ALARM_CHANGED_EVENT, syncNative);
      if (appStateHandle) {
        void appStateHandle.remove();
      }
    };
  }, [
    settings.reminderEnabled,
    settings.reminderTime,
    settings.weeklySummaryInReminder,
    settings.discreetMode,
    settings.discreetFrom,
    settings.discreetTo,
    lockEnabled,
    activeHabits,
    logs,
    slips,
    initialLoaded
  ]);

  // Caminho web (PWA / navegador): checa por intervalo e Service Worker
  const hasHabitReminders = activeHabits.some((h) => h.kind !== 'avoid' && isValidTime(h.reminderTime));

  useEffect(() => {
    if (Capacitor.isNativePlatform() || (!settings.reminderEnabled && !hasHabitReminders) || !initialLoaded) return;

    const check = () => {
      const now = new Date();
      const todayKey = toDateKey(now);

      if (settings.reminderEnabled) {
        // Hábitos semanais só contam como pendentes enquanto a meta da semana não foi cumprida
        // Hábitos a evitar não ficam pendentes: já valem como feitos até haver um escorregão
        const scheduled = getHabitsForDate(activeHabits, now).filter(
          (h) => h.kind !== 'avoid' && isDueOn(h, now, logs)
        );
        const done = logs[todayKey] || [];
        const pending = scheduled.filter((h) => !done.includes(h.id));
        const pendingCount = pending.length;

        // Domingo, se permitido: acrescenta a taxa da semana. Só a frase da taxa, que não tem nomes de
        // hábitos (a notificação aparece na tela de bloqueio). Conta o domingo como dia encerrado.
        let summaryLine: string | null = null;
        if (settings.weeklySummaryInReminder && now.getDay() === 0) {
          const summary = buildWeeklySummary(activeHabits, logs, now, { slips, today: addDays(now, 1) });
          if (summary.rate !== null) summaryLine = summary.sentences[0];
        }

        if (
          shouldSendReminder({
            now,
            time: settings.reminderTime,
            lastSentKey: getLastReminderKey(),
            todayKey,
            pendingCount,
            allowEmpty: summaryLine !== null
          })
        ) {
          setLastReminderKey(todayKey);
          // Com exatamente 1 pendente, oferece "Marcar como feito". O texto é sempre genérico (sem título),
          // então nada vaza com o Modo Discreto/hideTitle; com vários pendentes, o toque só abre o app.
          void showSystemNotification(
            'MONO // HABITS',
            [
              pendingCount === 0
                ? null
                : pendingCount === 1
                ? 'Falta 1 hábito para hoje.'
                : `Faltam ${pendingCount} hábitos para hoje.`,
              summaryLine
            ]
              .filter(Boolean)
              .join(' '),
            'daily-reminder',
            // Hábito com meta do Pomo ainda não cumprida não pode ser marcado: sem o botão
            pendingCount === 1 && !getGoalLock(pending[0], pomoSessions, todayKey)
              ? {
                  actions: [{ action: 'complete', title: 'Marcar como feito' }],
                  data: { habitId: pending[0].id, dateKey: todayKey }
                }
              : {}
          );
        }
      }

      // Lembretes individuais por hábito na web/PWA (somente com o app aberto ou em segundo plano)
      if (hasHabitReminders) {
        const sentMap = getHabitRemindersSent(todayKey);
        const dueReminders = getDueWebHabitReminders({
          now,
          habits: activeHabits,
          logs,
          slips,
          isDiscreetAt: (at) => lockEnabled || discreet || isDiscreetNow(settings, at),
          sentMap
        });
        if (dueReminders.length > 0) {
          const nextSent = { ...sentMap };
          for (const item of dueReminders) {
            nextSent[item.habit.id] = item.sentToken;
          }
          setHabitRemindersSent(nextSent);
          for (const item of dueReminders) {
            const canComplete = !getGoalLock(item.habit, pomoSessions, item.dateKey);
            void showSystemNotification(
              item.title,
              item.body,
              item.tag,
              canComplete
                ? {
                    actions: [{ action: 'complete', title: 'Marcar como feito' }],
                    data: { habitId: item.habit.id, dateKey: item.dateKey }
                  }
                : { data: { habitId: item.habit.id, dateKey: item.dateKey } }
            );
          }
        }
      }
    };

    check();
    const id = window.setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', check);
    };
  }, [
    settings.reminderEnabled,
    settings.reminderTime,
    settings.weeklySummaryInReminder,
    settings.discreetMode,
    settings.discreetFrom,
    settings.discreetTo,
    discreet,
    lockEnabled,
    hasHabitReminders,
    activeHabits,
    logs,
    slips,
    pomoSessions,
    initialLoaded
  ]);

  return null;
};
