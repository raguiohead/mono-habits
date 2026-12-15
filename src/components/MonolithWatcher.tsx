import React, { useEffect, useRef, useState } from 'react';
import { useHabits } from '@/context/HabitsContext';
import { useSettings } from '@/context/SettingsContext';
import { isReducedMotion } from '@/lib/dayComplete';
import { detectMonolithLevelUp, monolithState } from '@/lib/monolith';
import { loadMonolithSeen, saveMonolithSeen } from '@/lib/storage';

const LEVEL_UP_FX_MS = 650;

/**
 * Detecta subida de nível do Monólito (`mono_habits_monolith_seen_v1`).
 * Na primeira execução semeia o nível atual em silêncio; ao subir, dispara a inversão de 600 ms
 * (respeitando reduzir movimento) e exibe o aviso "Nova camada no seu Monólito.".
 */
export const MonolithWatcher: React.FC = () => {
  const { habits, logs, graces, slips, initialLoaded, showToast } = useHabits();
  const { settings } = useSettings();
  const [playing, setPlaying] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!initialLoaded) return;
    const now = new Date();
    const seen = loadMonolithSeen();
    const { level } = monolithState({ habits, logs, slips, graces, today: now, seenLevel: seen });
    const { leveledUp, nextSeen } = detectMonolithLevelUp(level, seen);

    if (seen === null) {
      saveMonolithSeen(nextSeen);
      return;
    }

    if (!leveledUp) return;
    // Só avisa com o app visível; fora de vista fica pendente até o usuário voltar
    if (document.visibilityState !== 'visible') return;

    saveMonolithSeen(nextSeen);
    if (settings.vibration && typeof navigator.vibrate === 'function') {
      navigator.vibrate(25);
    }

    const systemReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (!isReducedMotion(settings.motion, systemReduced)) {
      setPlaying(true);
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setPlaying(false), LEVEL_UP_FX_MS);
    }

    showToast('Nova camada no seu Monólito.');
  }, [habits, logs, graces, slips, initialLoaded, settings.motion, settings.vibration, showToast]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  if (!playing) return null;
  return (
    <div
      data-testid="monolith-levelup-fx"
      aria-hidden="true"
      className="day-complete-fx day-complete-fx--short"
    />
  );
};
