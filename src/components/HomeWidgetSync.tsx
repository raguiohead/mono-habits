import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useHabits } from '@/context/HabitsContext';
import { useSettings } from '@/context/SettingsContext';
import { useAppLock } from '@/context/LockContext';
import { buildWidgetSnapshot } from '@/lib/widgetSnapshot';
import { drainWidgetCompletions, syncWidgetSnapshot } from '@/lib/homeWidget';

const WIDGET_SYNC_DEBOUNCE_MS = 500;

/**
 * Mantém o widget nativo do Android sincronizado com o estado do app:
 * - Drena a fila de check-ins feitos pelo widget quando os dados ficam prontos e em `visibilitychange`.
 * - Grava a foto (snapshot) de hoje e amanhã em SharedPreferences com debounce de 500 ms.
 */
export const HomeWidgetSync: React.FC = () => {
  const {
    initialLoaded,
    dataReady,
    habits,
    logs,
    slips,
    pomoSessions,
    completeHabit,
    showToast
  } = useHabits();
  const { discreet } = useSettings();
  const { enabled: lockEnabled } = useAppLock();

  // Refs para os ouvintes sempre usarem os dados mais recentes sem reassinar a cada mudança
  const habitsRef = useRef(habits);
  habitsRef.current = habits;
  const completeRef = useRef(completeHabit);
  completeRef.current = completeHabit;
  const toastRef = useRef(showToast);
  toastRef.current = showToast;
  const busyRef = useRef(false);
  const prevPrivateRef = useRef(Boolean(discreet || lockEnabled));

  // Garante que a fila inicial do widget seja drenada antes da primeira gravação de snapshot,
  // evitando sobrescrever um check-in recém-feito com o app fechado
  const [initialDrainDone, setInitialDrainDone] = useState(false);
  const [visibilityTick, setVisibilityTick] = useState(0);

  // 1. Drenagem da fila de check-ins do widget (ao ficar pronto e ao voltar ao primeiro plano)
  useEffect(() => {
    if (!dataReady || !Capacitor.isNativePlatform()) return;

    let alive = true;

    const apply = async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        const items = await drainWidgetCompletions();
        let applied = 0;
        for (const item of items) {
          // Ignora hábitos que foram excluídos desde que a foto foi gerada
          if (!habitsRef.current.some((h) => h.id === item.habitId)) continue;
          if (await completeRef.current(item.habitId, item.dateKey)) applied++;
        }
        if (applied > 0) {
          toastRef.current(
            applied === 1
              ? 'Hábito marcado como feito pelo widget.'
              : `${applied} hábitos marcados como feitos pelo widget.`
          );
        }
      } catch (err) {
        console.warn('[Widget] Falha ao aplicar fila de conclusões:', err);
      } finally {
        busyRef.current = false;
        if (alive) setInitialDrainDone(true);
      }
    };

    void apply();

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void apply();
        setVisibilityTick((n) => n + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [dataReady]);

  // 2. Atualização da foto do widget quando dados ou privacidade mudam (debounce 500 ms)
  useEffect(() => {
    if (!initialLoaded || !initialDrainDone || !Capacitor.isNativePlatform()) return;

    const isPrivate = Boolean(discreet || lockEnabled);
    const becamePrivate = isPrivate && !prevPrivateRef.current;
    prevPrivateRef.current = isPrivate;

    const push = () => {
      const snapshot = buildWidgetSnapshot({
        now: new Date(),
        habits,
        logs,
        slips,
        pomoSessions,
        discreet,
        lockEnabled
      });
      void syncWidgetSnapshot(snapshot);
    };

    // Ao ligar privacidade (PIN ou Modo Discreto), limpa o widget imediatamente sem esperar o debounce
    if (becamePrivate) {
      push();
      return;
    }

    const timer = window.setTimeout(push, WIDGET_SYNC_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [initialLoaded, initialDrainDone, habits, logs, slips, pomoSessions, discreet, lockEnabled, visibilityTick]);

  return null;
};
