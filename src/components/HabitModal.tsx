import React, { useState, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { X, Eye, EyeOff, Minus, Plus, ImagePlus, Trash2, Loader2, AlertCircle, ChevronDown } from 'lucide-react';
import { HabitCover } from './HabitCover';
import { CoverFramer } from './CoverFramer';
import { Switch } from './settingsControls';
import { COVER_PATTERNS, COVER_TONES, DEFAULT_COVER_TONE, isKnownTone, patternLabel } from '@/lib/covers';
import { CoverImageError, fileToCover } from '@/lib/imageResize';
import { HABIT_ICONS } from './HabitIcon';
import { ModalShell } from './ModalShell';
import { DAYS_SHORT } from '@/lib/dateUtils';
import { type Habit, type HabitCover as HabitCoverData, type HabitKind, type HabitPeriod } from '@/types/habit';
import { normalizeKind } from '@/lib/avoid';
import {
  MAX_WEEKLY_TARGET,
  MIN_WEEKLY_TARGET,
  applyWeeklyTargetChange,
  hasWeeklyTarget,
  normalizeWeeklyTarget,
  targetForWeek,
  weekStartKey
} from '@/lib/weekly';
import { formatFriendlyDate } from '@/lib/dateUtils';
import {
  DEFAULT_GOAL_MINUTES,
  DEFAULT_GOAL_SESSIONS,
  GOAL_LIMITS,
  normalizePomoGoal
} from '@/lib/pomoGoals';
import {
  AMOUNT_UNIT_MAX,
  DEFAULT_COUNT_TARGET,
  DEFAULT_MINUTES_TARGET,
  MAX_AMOUNT_TARGET,
  MIN_AMOUNT_TARGET,
  normalizeAmountGoal
} from '@/lib/amountGoals';
import { useHabits } from '@/context/HabitsContext';
import { useDiscreet } from '@/context/SettingsContext';
import { MAX_FEATURED, canFeature } from '@/lib/bento';
import { HABIT_DESCRIPTION_MAX, sanitizeHabitDescription } from '@/lib/habitDescription';
import { defaultReminderTimeForPeriod, normalizeReminderTime } from '@/lib/habitReminders';
import { getPermission, refreshNativePermission, requestPermission } from '@/lib/notifications';
import { PERIOD_LABEL, normalizePeriod } from '@/lib/periods';
import { isValidTime } from '@/lib/settings';

interface HabitModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (habitData: Omit<Habit, 'id' | 'createdAt'> & { id?: string; createdAt?: number }) => void;
  initialHabit?: Habit | null;
}

const PERIOD_OPTIONS: HabitPeriod[] = ['any', 'morning', 'afternoon', 'evening'];

const COMMON_CATEGORIES = ['Saúde', 'Intelecto', 'Trabalho', 'Rotina', 'Mente', 'Finanças', 'Geral'];

export const HabitModal: React.FC<HabitModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialHabit
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('target');
  const [hideTitle, setHideTitle] = useState(false);
  const [period, setPeriod] = useState<HabitPeriod>('any');
  // Lembrete individual por hábito (opcional; indisponível para hábitos a evitar)
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderTime, setReminderTime] = useState(() => defaultReminderTimeForPeriod('any'));
  const [reminderTimeTouched, setReminderTimeTouched] = useState(false);
  const [reminderPermissionHelp, setReminderPermissionHelp] = useState<string | null>(null);
  const [featured, setFeatured] = useState(false);
  const [cover, setCover] = useState<HabitCoverData | undefined>(undefined);
  const [coverTone, setCoverTone] = useState(DEFAULT_COVER_TONE);
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState('');
  const [titleError, setTitleError] = useState('');
  const [frequencyError, setFrequencyError] = useState('');
  const [amountError, setAmountError] = useState('');
  const titleInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverJob = useRef(0); // invalida processamentos pendentes ao reabrir/fechar
  const { habits, showToast } = useHabits();
  // Modo discreto global: o nome e a descrição aparecem mascarados enquanto se edita
  const { active: discreet } = useDiscreet();
  // Destaque do layout bento: limite de MAX_FEATURED (editar um já destacado não conta contra si)
  const featuredAllowed = canFeature(habits, initialHabit?.id) || Boolean(initialHabit?.featured);
  // Construir (marcar quando fizer) ou evitar (registrar só quando escorregar)
  const [kind, setKind] = useState<HabitKind>('build');
  // Meta de quantidade ou tempo (mutuamente exclusiva com Meta com Pomo e com kind: 'avoid')
  const [amountMode, setAmountMode] = useState<'binary' | 'count' | 'minutes'>('binary');
  const [countTarget, setCountTarget] = useState(String(DEFAULT_COUNT_TARGET));
  const [minutesTarget, setMinutesTarget] = useState(String(DEFAULT_MINUTES_TARGET));
  const [amountUnit, setAmountUnit] = useState('');
  // Meta com Pomo (desligada por padrão); guarda o alvo de cada tipo separadamente
  const [goalEnabled, setGoalEnabled] = useState(false);
  const [goalType, setGoalType] = useState<'minutes' | 'sessions'>('minutes');
  const [goalMinutes, setGoalMinutes] = useState(DEFAULT_GOAL_MINUTES);
  const [goalSessions, setGoalSessions] = useState(DEFAULT_GOAL_SESSIONS);
  const [frequency, setFrequency] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  // Dias fixos ou meta semanal (o hábito semanal aparece todos os dias)
  const [scheduleMode, setScheduleMode] = useState<'days' | 'weekly'>('days');
  const [weeklyTarget, setWeeklyTarget] = useState(3);
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);

  useEffect(() => {
    coverJob.current += 1;
    setCoverBusy(false);
    setCoverError('');
    setTitleError('');
    setFrequencyError('');
    setAmountError('');
    setReminderPermissionHelp(null);
    setCover(initialHabit?.cover);
    setCoverTone(
      initialHabit?.cover?.type === 'pattern' && isKnownTone(initialHabit.cover.tone)
        ? initialHabit.cover.tone
        : DEFAULT_COVER_TONE
    );
    if (initialHabit) {
      const initialPeriod = normalizePeriod(initialHabit.period);
      const initialKind = normalizeKind(initialHabit.kind);
      const savedReminder = normalizeReminderTime(initialHabit.reminderTime);
      setTitle(initialHabit.title);
      setCategory(initialHabit.category || '');
      setDescription(initialHabit.description || '');
      setIcon(initialHabit.icon || 'target');
      setHideTitle(Boolean(initialHabit.hideTitle));
      setPeriod(initialPeriod);
      const hasSavedReminder = Boolean(savedReminder) && initialKind !== 'avoid';
      setReminderEnabled(hasSavedReminder);
      setReminderTime(savedReminder ?? defaultReminderTimeForPeriod(initialPeriod));
      setReminderTimeTouched(Boolean(savedReminder));
      if (hasSavedReminder && !Capacitor.isNativePlatform()) {
        const perm = getPermission();
        if (perm === 'unsupported') {
          setReminderPermissionHelp(
            'Este navegador não suporta notificações. O horário será salvo apenas para posicionar o hábito na visão Dia.'
          );
        } else if (perm === 'denied') {
          setReminderPermissionHelp(
            'Notificações bloqueadas no navegador. O horário vale na visão Dia; para receber avisos, clique no ícone de cadeado ou configurações na barra de endereço e permita notificações.'
          );
        }
      }
      setFeatured(Boolean(initialHabit.featured));
      setKind(initialKind);
      const goal = normalizePomoGoal(initialHabit.pomoGoal);
      const amount = !goal && normalizeKind(initialHabit.kind) !== 'avoid'
        ? normalizeAmountGoal(initialHabit.amountGoal)
        : undefined;
      setAmountMode(amount?.type ?? 'binary');
      setCountTarget(String(amount?.type === 'count' ? amount.target : DEFAULT_COUNT_TARGET));
      setMinutesTarget(String(amount?.type === 'minutes' ? amount.target : DEFAULT_MINUTES_TARGET));
      setAmountUnit(amount?.type === 'count' ? (amount.unit ?? '') : '');
      setGoalEnabled(Boolean(goal));
      setGoalType(goal?.type ?? 'minutes');
      setGoalMinutes(goal?.type === 'minutes' ? goal.target : DEFAULT_GOAL_MINUTES);
      setGoalSessions(goal?.type === 'sessions' ? goal.target : DEFAULT_GOAL_SESSIONS);
      setFrequency(initialHabit.frequency || [0, 1, 2, 3, 4, 5, 6]);
      setScheduleMode(hasWeeklyTarget(initialHabit) ? 'weekly' : 'days');
      setWeeklyTarget(normalizeWeeklyTarget(initialHabit.weeklyTarget) ?? 3);
      setMoreOptionsOpen(
        Boolean(
          initialHabit.cover ||
          initialHabit.description?.trim() ||
          hasSavedReminder ||
          (goal && initialKind !== 'avoid')
        )
      );
    } else {
      setTitle('');
      setCategory('Saúde');
      setDescription('');
      setIcon('target');
      setHideTitle(false);
      setFeatured(false);
      setPeriod('any');
      setReminderEnabled(false);
      setReminderTime(defaultReminderTimeForPeriod('any'));
      setReminderTimeTouched(false);
      setKind('build');
      setAmountMode('binary');
      setCountTarget(String(DEFAULT_COUNT_TARGET));
      setMinutesTarget(String(DEFAULT_MINUTES_TARGET));
      setAmountUnit('');
      setGoalEnabled(false);
      setGoalType('minutes');
      setGoalMinutes(DEFAULT_GOAL_MINUTES);
      setGoalSessions(DEFAULT_GOAL_SESSIONS);
      setFrequency([0, 1, 2, 3, 4, 5, 6]);
      setScheduleMode('days');
      setWeeklyTarget(3);
      setMoreOptionsOpen(false);
    }
  }, [initialHabit, isOpen]);

  useEffect(() => {
    if (!isOpen || !Capacitor.isNativePlatform()) return;
    void refreshNativePermission();
  }, [isOpen]);

  // Mudar a meta de um hábito semanal vale só a partir da próxima semana
  const pendingNote = (() => {
    if (!initialHabit || scheduleMode !== 'weekly' || !hasWeeklyTarget(initialHabit)) return null;
    const today = new Date();
    const current = targetForWeek(initialHabit, weekStartKey(today));
    if (current === null) return null;
    const next = applyWeeklyTargetChange(initialHabit, weeklyTarget, today);
    if (next.weeklyTarget === undefined || next.weeklyTarget === current) return null;
    return `Esta semana continua ${current}x; a nova meta (${weeklyTarget}x) vale a partir de ${formatFriendlyDate(next.weeklyTargetFrom ?? '')}.`;
  })();

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setTitleError('Informe o nome do hábito.');
      titleInputRef.current?.focus();
      titleInputRef.current?.scrollIntoView({ block: 'nearest' });
      return;
    }
    setTitleError('');

    if ((scheduleMode === 'days' || kind === 'avoid') && frequency.length === 0) {
      setFrequencyError('Selecione ao menos um dia da semana.');
      return;
    }
    setFrequencyError('');

    let amountGoal: Habit['amountGoal'];
    if (kind === 'build' && !goalEnabled && amountMode !== 'binary') {
      const rawTarget = Number(amountMode === 'count' ? countTarget : minutesTarget);
      if (!Number.isFinite(rawTarget) || rawTarget < MIN_AMOUNT_TARGET || rawTarget > MAX_AMOUNT_TARGET) {
        setAmountError(`Informe uma meta diária entre ${MIN_AMOUNT_TARGET} e ${MAX_AMOUNT_TARGET}.`);
        amountInputRef.current?.focus();
        return;
      }
      setAmountError('');
      const preservedStep =
        initialHabit?.amountGoal?.type === amountMode ? initialHabit.amountGoal.step : undefined;
      amountGoal = normalizeAmountGoal({
        type: amountMode,
        target: rawTarget,
        ...(amountMode === 'count' ? { unit: amountUnit } : {}),
        ...(preservedStep ? { step: preservedStep } : {})
      });
    } else {
      setAmountError('');
    }

    onSave({
      id: initialHabit ? initialHabit.id : undefined,
      title: title.trim(),
      category: category.trim() || 'Geral',
      description: sanitizeHabitDescription(description),
      cover, // ausente = sem capa (saveHabit apaga o campo)
      icon: icon || 'target',
      hideTitle,
      featured: featured && featuredAllowed,
      period,
      // Hábito a evitar não tem lembrete individual, meta do Pomo, meta de quantidade nem meta semanal
      reminderTime: reminderEnabled && kind === 'build' && isValidTime(reminderTime) ? reminderTime : undefined,
      kind,
      pomoGoal: goalEnabled && amountMode === 'binary' && kind === 'build'
        ? normalizePomoGoal({ type: goalType, target: goalType === 'minutes' ? goalMinutes : goalSessions })
        : undefined,
      amountGoal,
      frequency: [...frequency].sort(),
      weeklyTarget: scheduleMode === 'weekly' && kind === 'build' ? weeklyTarget : undefined,
      archived: initialHabit ? initialHabit.archived : false,
      createdAt: initialHabit ? initialHabit.createdAt : Date.now()
    });

    onClose();
  };

  const toggleDay = (dayIndex: number) => {
    setFrequencyError('');
    setFrequency((prev) =>
      prev.includes(dayIndex) ? prev.filter((d) => d !== dayIndex) : [...prev, dayIndex]
    );
  };

  const handleSelectPeriod = (nextPeriod: HabitPeriod) => {
    setPeriod(nextPeriod);
    if (!reminderTimeTouched) {
      setReminderTime(defaultReminderTimeForPeriod(nextPeriod));
    }
  };

  const handleToggleReminder = async (next: boolean) => {
    if (!next) {
      setReminderEnabled(false);
      setReminderPermissionHelp(null);
      return;
    }

    if (Capacitor.isNativePlatform()) {
      let perm = await refreshNativePermission();
      if (perm !== 'granted' && perm !== 'unsupported') {
        perm = await requestPermission();
      }
      if (perm === 'granted') {
        setReminderPermissionHelp(null);
        if (!reminderTimeTouched) {
          setReminderTime(defaultReminderTimeForPeriod(period));
        }
        setReminderEnabled(true);
      } else {
        setReminderEnabled(false);
        setReminderPermissionHelp(
          perm === 'unsupported'
            ? 'Este navegador não suporta notificações do sistema.'
            : 'As notificações estão bloqueadas. Libere nas configurações do sistema/navegador para receber avisos.'
        );
      }
      return;
    }

    // Na web: permite escolher o horário mesmo sem permissão (ele também posiciona o hábito na visão Dia)
    let perm = getPermission();
    if (perm === 'default') {
      perm = await requestPermission();
    }
    if (!reminderTimeTouched) {
      setReminderTime(defaultReminderTimeForPeriod(period));
    }
    setReminderEnabled(true);

    if (perm === 'granted') {
      setReminderPermissionHelp(null);
    } else if (perm === 'unsupported') {
      setReminderPermissionHelp(
        'Este navegador não suporta notificações. O horário será salvo apenas para posicionar o hábito na visão Dia.'
      );
      showToast('Navegador sem suporte a notificações. Horário salvo para a visão Dia.');
    } else {
      setReminderPermissionHelp(
        'Notificações bloqueadas no navegador. O horário será salvo para a visão Dia; para receber avisos, clique no ícone de cadeado ou configurações na barra de endereço e permita notificações.'
      );
      showToast('Notificações bloqueadas no navegador. Libere nas configurações do site para receber avisos.');
    }
  };

  const pickPattern = (pattern: string) => {
    coverJob.current += 1; // descarta um envio de imagem ainda em processamento
    setCoverBusy(false);
    setCoverError('');
    setCover({ type: 'pattern', pattern, tone: coverTone });
  };

  const pickTone = (tone: string) => {
    setCoverTone(tone);
    setCover((c) => (c?.type === 'pattern' ? { ...c, tone } : c));
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite escolher o mesmo arquivo de novo
    if (!file) return;
    const job = ++coverJob.current;
    setCoverBusy(true);
    setCoverError('');
    try {
      const result = await fileToCover(file);
      if (job !== coverJob.current) return;
      setCover(result);
    } catch (err) {
      if (job !== coverJob.current) return;
      setCoverError(err instanceof CoverImageError ? err.message : 'Não foi possível processar a imagem.');
    } finally {
      if (job === coverJob.current) setCoverBusy(false);
    }
  };

  const removeCover = () => {
    coverJob.current += 1;
    setCoverBusy(false);
    setCoverError('');
    setCover(undefined);
  };

  const selectedPattern = cover?.type === 'pattern' ? cover.pattern : null;

  return (
    <ModalShell labelledBy="habit-modal-title" onClose={onClose} widthClass="sm:max-w-lg" scrollLayout="content">
      {/* Topo fixo */}
      <div className="shrink-0 flex items-center justify-between px-6 pt-5 pb-3 border-b border-zinc-200/80 dark:border-zinc-800">
        <div>
          <h3 id="habit-modal-title" className="text-base font-semibold tracking-tight">
            {initialHabit ? 'Editar Hábito' : 'Novo Hábito'}
          </h3>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Configure sua rotina com estética minimalista
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="w-11 h-11 -mr-2 flex items-center justify-center rounded-xl opacity-60 hover:opacity-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Formulário com corpo rolável e rodapé fixo */}
      <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 text-xs">
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
          {/* Tipo: construir ou evitar */}
          <div>
            <span id="habit-kind-label" className="block mb-1.5 font-medium text-zinc-700 dark:text-zinc-300">
              Tipo de hábito
            </span>
            <div role="radiogroup" aria-labelledby="habit-kind-label" className="grid grid-cols-2 gap-1.5">
              {([
                { value: 'build', label: 'Construir hábito' },
                { value: 'avoid', label: 'Evitar hábito' }
              ] as const).map((opt) => (
                <button
                  type="button"
                  key={opt.value}
                  role="radio"
                  aria-checked={kind === opt.value}
                  onClick={() => setKind(opt.value)}
                  className={`min-h-[44px] rounded-xl text-xs font-mono border transition-all ${
                    kind === opt.value
                      ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 font-semibold'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {kind === 'avoid'
                ? 'Você só registra quando escorregar. Os dias sem registro contam como limpos, e um escorregão não apaga o que você já conquistou.'
                : 'Você marca o hábito nos dias em que o fizer.'}
            </p>
          </div>

          {/* Nome */}
          <div>
            <label htmlFor="habit-title" className="block font-medium mb-1.5 text-zinc-700 dark:text-zinc-300">
              Nome do Hábito *
            </label>
            <input
              ref={titleInputRef}
              id="habit-title"
              type={discreet ? 'password' : 'text'}
              autoComplete="off"
              required
              aria-invalid={titleError ? true : undefined}
              aria-describedby={titleError ? 'habit-title-error' : undefined}
              maxLength={80}
              placeholder="Ex: Meditação matinal (15 min)"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (titleError) setTitleError('');
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl border bg-zinc-50 dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-950 dark:focus:ring-zinc-50 text-xs ${
                titleError
                  ? 'border-zinc-950 dark:border-zinc-50 ring-1 ring-zinc-950 dark:ring-zinc-50'
                  : 'border-zinc-200 dark:border-zinc-800'
              }`}
            />
            {titleError && (
              <p
                id="habit-title-error"
                role="alert"
                className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-900 dark:text-zinc-100"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{titleError}</span>
              </p>
            )}
          </div>

          {/* Categoria */}
          <div>
            <label htmlFor="habit-category" className="block font-medium mb-1.5 text-zinc-700 dark:text-zinc-300">
              Categoria
            </label>
            <input
              id="habit-category"
              type="text"
              placeholder="Ex: Saúde, Foco, Trabalho..."
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-950 dark:focus:ring-zinc-50 text-xs mb-2"
            />
            {/* Sugestões de Categoria */}
            <div className="flex flex-wrap gap-1.5">
              {COMMON_CATEGORIES.map((cat) => (
                <button
                  type="button"
                  key={cat}
                  onClick={() => setCategory(cat)}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors ${
                    category === cat
                      ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Seletor de Ícones (16 ícones minimalistas) */}
          <div>
            <label className="block font-medium mb-1.5 text-zinc-700 dark:text-zinc-300">
              Ícone Representativo
            </label>
            <div className="grid grid-cols-8 gap-1.5">
              {HABIT_ICONS.map((item) => {
                const IconComponent = item.Icon;
                const isSelected = icon === item.key;
                return (
                  <button
                    type="button"
                    key={item.key}
                    onClick={() => setIcon(item.key)}
                    aria-label={`Ícone: ${item.label}`}
                    className={`p-2.5 rounded-xl border flex items-center justify-center transition-all ${
                      isSelected
                        ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 scale-105'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
                    }`}
                    title={item.label}
                  >
                    <IconComponent className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Modo Discreto (Ocultar Nome do Hábito) */}
          <button
            type="button"
            role="switch"
            aria-checked={hideTitle}
            onClick={() => setHideTitle(!hideTitle)}
            className={`w-full min-h-[44px] flex items-center justify-between gap-3 p-3 rounded-2xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
              hideTitle
                ? 'bg-zinc-100 dark:bg-zinc-900 border-zinc-400 dark:border-zinc-700'
                : 'bg-zinc-50 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              {hideTitle ? (
                <EyeOff className="w-4 h-4 shrink-0 text-zinc-900 dark:text-zinc-100" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4 shrink-0 opacity-60" aria-hidden="true" />
              )}
              <span className="min-w-0">
                <span className="block font-medium text-xs">Modo Discreto (Ocultar Nome)</span>
                <span className="block text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Exibe apenas o ícone e a tag na fita diária para privacidade visual
                </span>
              </span>
            </span>
            <span
              aria-hidden="true"
              className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                hideTitle ? 'bg-zinc-950 dark:bg-zinc-50' : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full transition-transform ${
                  hideTitle
                    ? 'translate-x-4 bg-white dark:bg-zinc-950'
                    : 'translate-x-0 bg-white'
                }`}
              />
            </span>
          </button>

          {/* Destaque no layout bento */}
          <div className="space-y-1.5">
            <button
              type="button"
              role="switch"
              aria-checked={featured && featuredAllowed}
              disabled={!featuredAllowed && !featured}
              onClick={() => setFeatured(!featured)}
              className="w-full min-h-[44px] flex items-center justify-between gap-3 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 text-left disabled:opacity-50"
            >
              <span>
                <span className="block font-medium text-xs">Destacar (fixar no topo)</span>
                <span className="block text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Fica no topo do Foco com marca de fixado; no layout Bento ocupa a largura toda (até {MAX_FEATURED} hábitos)
                </span>
              </span>
              <span
                aria-hidden="true"
                className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                  featured && featuredAllowed ? 'bg-zinc-950 dark:bg-zinc-50' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full transition-transform ${
                    featured && featuredAllowed ? 'translate-x-4 bg-white dark:bg-zinc-950' : 'translate-x-0 bg-white'
                  }`}
                />
              </span>
            </button>
            {!featuredAllowed && !initialHabit?.featured && (
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Limite de {MAX_FEATURED} hábitos em destaque atingido. Remova um destaque para escolher outro.
              </p>
            )}
          </div>

          {/* Frequência: dias fixos ou meta semanal */}
          <div className="space-y-2">
            <span id="habit-schedule-label" className="block font-medium text-zinc-700 dark:text-zinc-300">
              {kind === 'avoid' ? 'Dias em que quero evitar' : 'Frequência'}
            </span>
            <div
              role="radiogroup"
              aria-labelledby="habit-schedule-label"
              className={`grid grid-cols-2 gap-1.5 ${kind === 'avoid' ? 'hidden' : ''}`}
            >
              {([
                { value: 'days', label: 'Dias fixos' },
                { value: 'weekly', label: 'X vezes por semana' }
              ] as const).map((opt) => (
                <button
                  type="button"
                  key={opt.value}
                  role="radio"
                  aria-checked={scheduleMode === opt.value}
                  onClick={() => setScheduleMode(opt.value)}
                  className={`min-h-[44px] rounded-xl text-xs font-mono border transition-all ${
                    scheduleMode === opt.value
                      ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 font-semibold'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {scheduleMode === 'days' || kind === 'avoid' ? (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400">Dias da semana</label>
                  <button
                    type="button"
                    onClick={() => {
                      setFrequency([0, 1, 2, 3, 4, 5, 6]);
                      setFrequencyError('');
                    }}
                    className="text-[11px] font-mono underline opacity-75 hover:opacity-100"
                  >
                    Marcar todos
                  </button>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {DAYS_SHORT.map((dayLabel, idx) => {
                    const selected = frequency.includes(idx);
                    return (
                      <button
                        type="button"
                        key={dayLabel}
                        onClick={() => toggleDay(idx)}
                        className={`py-2 rounded-xl text-xs font-mono border transition-all ${
                          selected
                            ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 font-semibold'
                            : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {dayLabel}
                      </button>
                    );
                  })}
                </div>
                {frequencyError && (
                  <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-900 dark:text-zinc-100">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{frequencyError}</span>
                  </p>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 space-y-2">
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setWeeklyTarget((v) => Math.max(MIN_WEEKLY_TARGET, v - 1))}
                    disabled={weeklyTarget <= MIN_WEEKLY_TARGET}
                    aria-label="Diminuir meta semanal"
                    className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <div className="min-w-[10ch] text-center font-mono" aria-live="polite">
                    <span className="text-2xl font-bold tabular-nums">{weeklyTarget}</span>{' '}
                    <span className="text-xs text-zinc-600 dark:text-zinc-400">{weeklyTarget === 1 ? 'vez/semana' : 'vezes/semana'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWeeklyTarget((v) => Math.min(MAX_WEEKLY_TARGET, v + 1))}
                    disabled={weeklyTarget >= MAX_WEEKLY_TARGET}
                    aria-label="Aumentar meta semanal"
                    className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed text-center">
                  O hábito aparece todos os dias e vale na semana (segunda a domingo) ao atingir a meta.
                </p>
                {pendingNote && (
                  <p className="text-[11px] text-zinc-700 dark:text-zinc-300 leading-relaxed text-center font-medium">
                    {pendingNote}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Período do Dia */}
          <div>
            <span id="habit-period-label" className="block mb-1.5 font-medium text-zinc-700 dark:text-zinc-300">
              Período do Dia
            </span>
            <div role="radiogroup" aria-labelledby="habit-period-label" className="grid grid-cols-4 gap-1.5">
              {PERIOD_OPTIONS.map((opt) => {
                const selected = period === opt;
                return (
                  <button
                    type="button"
                    key={opt}
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleSelectPeriod(opt)}
                    className={`min-h-[44px] px-1 rounded-xl text-[11px] leading-tight font-mono border transition-all ${
                      selected
                        ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 font-semibold'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {PERIOD_LABEL[opt]}
                  </button>
                );
              })}
            </div>
          </div>

          {kind === 'build' && (
            <>
          {/* Tipo de meta: feito ou não, quantidade ou tempo */}
          <div className="space-y-2">
            <span id="habit-amount-mode-label" className="block font-medium text-zinc-700 dark:text-zinc-300">
              Tipo de meta
            </span>
            <div role="radiogroup" aria-labelledby="habit-amount-mode-label" className="grid grid-cols-3 gap-1.5">
              {([
                { value: 'binary', label: 'Feito ou não' },
                { value: 'count', label: 'Quantidade' },
                { value: 'minutes', label: 'Tempo' }
              ] as const).map((opt) => {
                const disabled = goalEnabled && opt.value !== 'binary';
                return (
                  <button
                    type="button"
                    key={opt.value}
                    role="radio"
                    aria-checked={amountMode === opt.value}
                    disabled={disabled}
                    onClick={() => setAmountMode(opt.value)}
                    className={`min-h-[44px] px-2 rounded-xl text-xs font-mono border transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                      amountMode === opt.value
                        ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 font-semibold'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {goalEnabled && (
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Desative a Meta com Pomo para usar meta de quantidade ou tempo.
              </p>
            )}

            {!goalEnabled && amountMode !== 'binary' && (
              <div className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 space-y-2.5">
                {amountMode === 'count' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="habit-amount-target" className="block font-medium mb-1 text-zinc-700 dark:text-zinc-300">
                        Meta diária *
                      </label>
                      <input
                        ref={amountInputRef}
                        id="habit-amount-target"
                        type="number"
                        inputMode="numeric"
                        min={MIN_AMOUNT_TARGET}
                        max={MAX_AMOUNT_TARGET}
                        required
                        aria-invalid={amountError ? true : undefined}
                        placeholder={String(DEFAULT_COUNT_TARGET)}
                        value={countTarget}
                        onChange={(e) => {
                          setCountTarget(e.target.value);
                          if (amountError) setAmountError('');
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-950 dark:focus:ring-zinc-50 text-xs font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="habit-amount-unit" className="block font-medium mb-1 text-zinc-700 dark:text-zinc-300">
                        Unidade (opcional)
                      </label>
                      <input
                        id="habit-amount-unit"
                        type={discreet ? 'password' : 'text'}
                        autoComplete="off"
                        maxLength={AMOUNT_UNIT_MAX}
                        placeholder="Ex: copos"
                        value={amountUnit}
                        onChange={(e) => setAmountUnit(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-950 dark:focus:ring-zinc-50 text-xs"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label htmlFor="habit-amount-target" className="block font-medium mb-1 text-zinc-700 dark:text-zinc-300">
                      Meta diária (minutos) *
                    </label>
                    <input
                      ref={amountInputRef}
                      id="habit-amount-target"
                      type="number"
                      inputMode="numeric"
                      min={MIN_AMOUNT_TARGET}
                      max={MAX_AMOUNT_TARGET}
                      required
                      aria-invalid={amountError ? true : undefined}
                      placeholder={String(DEFAULT_MINUTES_TARGET)}
                      value={minutesTarget}
                      onChange={(e) => {
                        setMinutesTarget(e.target.value);
                        if (amountError) setAmountError('');
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-950 dark:focus:ring-zinc-50 text-xs font-mono tabular-nums"
                    />
                  </div>
                )}
                {amountError && (
                  <p role="alert" className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-900 dark:text-zinc-100">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{amountError}</span>
                  </p>
                )}
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  O hábito conta como concluído quando o progresso do dia atinge a meta.
                </p>
              </div>
              )}
            </div>

            </>
          )}

          {/* Mais opções: descrição, capa, lembrete e meta com Pomo */}
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/20 overflow-hidden">
            <button
              type="button"
              aria-expanded={moreOptionsOpen}
              aria-controls="habit-more-options"
              onClick={() => setMoreOptionsOpen((open) => !open)}
              className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100/70 dark:hover:bg-zinc-800/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
            >
              <span>Mais opções</span>
              <ChevronDown
                className={`w-4 h-4 text-zinc-500 transition-transform ${moreOptionsOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {moreOptionsOpen && (
              <div id="habit-more-options" className="px-3.5 pb-4 pt-3 space-y-4 border-t border-zinc-200/70 dark:border-zinc-800">
          {/* Descrição (opcional) */}
          <div>
            <label htmlFor="habit-description" className="block font-medium mb-1.5 text-zinc-700 dark:text-zinc-300">
              Descrição (opcional)
            </label>
            <textarea
              id="habit-description"
              rows={2}
              maxLength={HABIT_DESCRIPTION_MAX}
              placeholder="Ex: 10 páginas antes de dormir"
              aria-describedby="habit-description-count"
              value={description}
              style={discreet ? ({ WebkitTextSecurity: 'disc' } as React.CSSProperties) : undefined}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-950 dark:focus:ring-zinc-50 text-xs resize-none"
            />
            <p
              id="habit-description-count"
              aria-live="polite"
              className="mt-1 text-right text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400"
            >
              {description.length}/{HABIT_DESCRIPTION_MAX}
            </p>
          </div>

          {/* Capa */}
          <div className="space-y-2">
            <span id="habit-cover-label" className="block font-medium text-zinc-700 dark:text-zinc-300">
              Capa (opcional)
            </span>
            {cover?.type === 'image' ? (
              <CoverFramer cover={cover} onChange={setCover} busy={coverBusy} />
            ) : (
              <div className="relative rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-100 dark:bg-zinc-900">
                <HabitCover cover={cover} className="w-full">
                  {!cover && (
                    <span className="absolute inset-0 flex items-center justify-center text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
                      Sem capa
                    </span>
                  )}
                </HabitCover>
                {coverBusy && (
                  <div className="absolute inset-0 flex items-center justify-center gap-2 bg-zinc-950/60 text-zinc-50 text-[11px] font-mono">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Processando imagem...
                  </div>
                )}
              </div>
            )}

            <div
              role="radiogroup"
              aria-labelledby="habit-cover-label"
              className="grid grid-cols-5 gap-1.5"
            >
              {COVER_PATTERNS.map((p) => {
                const selected = selectedPattern === p.id;
                return (
                  <button
                    type="button"
                    key={p.id}
                    role="radio"
                    aria-checked={selected}
                    aria-label={p.label}
                    title={p.label}
                    onClick={() => pickPattern(p.id)}
                    className={`min-h-[44px] rounded-xl border p-0.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-950 ${
                      selected
                        ? 'border-zinc-950 dark:border-zinc-50 ring-1 ring-zinc-950 dark:ring-zinc-50'
                        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400'
                    }`}
                  >
                    <HabitCover
                      cover={{ type: 'pattern', pattern: p.id, tone: coverTone }}
                      aspectRatio={1}
                      scale={0.5}
                      className="w-full rounded-[9px]"
                    />
                  </button>
                );
              })}
            </div>
            {selectedPattern && (
              <p className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400">{patternLabel(selectedPattern)}</p>
            )}

            <div role="radiogroup" aria-label="Tom da capa" className="grid grid-cols-3 gap-1.5">
              {COVER_TONES.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  role="radio"
                  aria-checked={coverTone === t.id}
                  onClick={() => pickTone(t.id)}
                  className={`min-h-[44px] rounded-xl text-xs font-mono border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50 ${
                    coverTone === t.id
                      ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 font-semibold'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={coverBusy}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
              >
                <ImagePlus className="w-4 h-4" aria-hidden="true" />
                Enviar imagem
              </button>
              <button
                type="button"
                disabled={!cover || coverBusy}
                onClick={removeCover}
                className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-50"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                Remover capa
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              tabIndex={-1}
              aria-label="Escolher imagem de capa"
              onChange={handleFile}
              className="sr-only"
            />
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
              A imagem é reduzida e fica salva no aparelho e na sua conta, junto com o hábito.
            </p>
            <p role="alert" aria-live="polite" className="text-[11px] font-medium text-zinc-900 dark:text-zinc-100 empty:hidden">
              {coverError}
            </p>
          </div>


                {kind === 'build' && (
                  <>
          {/* Lembrete */}
          <div
            className={`p-3 rounded-2xl border space-y-3 transition-colors ${
              reminderEnabled
                ? 'bg-zinc-100 dark:bg-zinc-900 border-zinc-400 dark:border-zinc-700'
                : 'bg-zinc-50 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800'
            }`}
          >
            <Switch
              label="Lembrar neste horário"
              description="Notifica no horário escolhido nos dias em que o hábito estiver previsto"
              checked={reminderEnabled}
              onChange={(next) => void handleToggleReminder(next)}
            />

            {reminderEnabled && (
              <div className="space-y-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-4">
                  <label htmlFor="habit-reminder-time" className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Horário do lembrete
                  </label>
                  <input
                    id="habit-reminder-time"
                    type="time"
                    value={reminderTime}
                    onChange={(e) => {
                      if (isValidTime(e.target.value)) {
                        setReminderTime(e.target.value);
                        setReminderTimeTouched(true);
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-base sm:text-xs font-mono tabular-nums focus:outline-none focus:ring-1 focus:ring-zinc-950 dark:focus:ring-zinc-50"
                  />
                </div>
                {!Capacitor.isNativePlatform() && !reminderPermissionHelp && (
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Na web, o lembrete dispara com o app aberto ou em segundo plano.
                  </p>
                )}
              </div>
            )}

            {reminderPermissionHelp && (
              <div
                role="alert"
                className="flex items-start gap-2 p-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-[11px] text-zinc-800 dark:text-zinc-200 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
                <span>{reminderPermissionHelp}</span>
              </div>
            )}
          </div>

          {/* Meta com Pomo */}
          <div
            className={`p-3 rounded-2xl border space-y-3 transition-colors ${
              goalEnabled
                ? 'bg-zinc-100 dark:bg-zinc-900 border-zinc-400 dark:border-zinc-700'
                : 'bg-zinc-50 dark:bg-zinc-900/40 border-zinc-200 dark:border-zinc-800'
            }`}
          >
            <button
              type="button"
              role="switch"
              aria-checked={goalEnabled}
              disabled={amountMode !== 'binary'}
              onClick={() => setGoalEnabled(!goalEnabled)}
              className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span>
                <span className="block font-medium text-xs">Meta com Pomo</span>
                <span className="block text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                  O hábito é concluído sozinho ao atingir a meta do dia com sessões de foco vinculadas
                </span>
              </span>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 ${
                  goalEnabled ? 'bg-zinc-950 dark:bg-zinc-50' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full transition-transform ${
                    goalEnabled ? 'translate-x-4 bg-white dark:bg-zinc-950' : 'translate-x-0 bg-white'
                  }`}
                />
              </span>
            </button>

            {amountMode !== 'binary' && (
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Desative a meta de quantidade ou tempo para usar a Meta com Pomo.
              </p>
            )}

            {goalEnabled && (
              <>
                <div role="radiogroup" aria-label="Tipo de meta do Pomo" className="grid grid-cols-2 gap-1.5">
                  {(['minutes', 'sessions'] as const).map((type) => (
                    <button
                      type="button"
                      key={type}
                      role="radio"
                      aria-checked={goalType === type}
                      onClick={() => setGoalType(type)}
                      className={`min-h-[44px] rounded-xl text-xs font-mono border transition-all ${
                        goalType === type
                          ? 'bg-zinc-950 text-zinc-50 border-zinc-950 dark:bg-zinc-50 dark:text-zinc-950 dark:border-zinc-50 font-semibold'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {type === 'minutes' ? 'Minutos focados' : 'Sessões de foco'}
                    </button>
                  ))}
                </div>

                {(() => {
                  const limits = GOAL_LIMITS[goalType];
                  const value = goalType === 'minutes' ? goalMinutes : goalSessions;
                  const setValue = goalType === 'minutes' ? setGoalMinutes : setGoalSessions;
                  const change = (delta: number) =>
                    setValue(Math.min(limits.max, Math.max(limits.min, value + delta)));
                  return (
                    <div className="flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => change(-limits.step)}
                        disabled={value <= limits.min}
                        aria-label="Diminuir meta"
                        className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <div className="min-w-[8ch] text-center font-mono" aria-live="polite">
                        <span className="text-2xl font-bold tabular-nums">{value}</span>{' '}
                        <span className="text-xs text-zinc-600 dark:text-zinc-400">{goalType === 'minutes' ? 'min/dia' : value === 1 ? 'foco/dia' : 'focos/dia'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => change(limits.step)}
                        disabled={value >= limits.max}
                        aria-label="Aumentar meta"
                        className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })()}
              </>
            )}
          </div>


                  </>
                )}
              </div>
            )}
          </div>
        </div>


        {/* Rodapé fixo */}
        <div className="shrink-0 flex items-center justify-end gap-2 px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-[#121215]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-xl font-medium border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2.5 rounded-xl font-medium bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors shadow-xs"
          >
            {initialHabit ? 'Salvar Alterações' : 'Criar Hábito'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};
