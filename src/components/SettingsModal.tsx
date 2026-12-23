import React, { useState, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  X,
  UserCheck,
  LogOut,
  Cloud,
  CheckCircle2,
  Accessibility,
  Bell,
  Flame,
  ShieldCheck,
  Download,
  Trash2,
  ArrowLeft,
  FileText,
  LayoutGrid,
  HelpCircle,
  RefreshCw,
  EyeOff,
  ChevronDown,
  ChevronRight,
  Lock,
  Link2,
  Database
} from 'lucide-react';
import { useAppLock } from '@/context/LockContext';
import { useHabits } from '@/context/HabitsContext';
import { useCalendar } from '@/context/CalendarContext';
import { useSettings } from '@/context/SettingsContext';
import { isFirebaseConfigured } from '@/lib/firebase';
import { exportLocalData } from '@/lib/storage';
import {
  checkNativeExactAlarm,
  getPermission,
  openNativeExactAlarmSetting,
  refreshNativePermission,
  requestPermission,
  showSystemNotification
} from '@/lib/notifications';
import { fetchLatestRelease, isNewerVersion, setLastUpdateCheckAt } from '@/lib/appUpdate';
import {
  formatIntegrationsSummary,
  isValidTime,
  type DiscreetMode,
  type FocusLayout,
  type MotionPref,
  type TextSize,
  type ThemePref
} from '@/lib/settings';
import { Avatar } from './Avatar';
import { ModalShell } from './ModalShell';
import { BTN, BTN_PRIMARY, SectionTitle, Switch } from './settingsControls';
import { LockSettings } from './LockSettings';
import { GoogleTasksSettingsSection } from './GoogleTasksSettingsSection';
import { GoogleCalendarSettingsSection } from './GoogleCalendarSettingsSection';
import { PrivacyContent } from './PrivacyPolicy';
import { AboutLink } from './AboutLink';
import { HelpView } from './HelpView';
import { isPushConfigured, isPushSupported, enablePush, disablePush } from '@/lib/pushClient';
import { PUSH_FAILURE_MESSAGE } from '@/lib/push';
import { isDoNotTrack } from '@/lib/usage';
import { dispatchShowUpdateNotice } from './UpdateNotice';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-[44px] rounded-lg text-xs transition-colors ${
            value === o.value
              ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 font-semibold shadow-xs'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const GRACE_OPTIONS: { value: '0' | '1' | '2'; label: string }[] = [
  { value: '0', label: 'Desativado' },
  { value: '1', label: '1 por mês' },
  { value: '2', label: '2 por mês' }
];

const TEXT_OPTIONS: { value: TextSize; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Grande' },
  { value: 'xlarge', label: 'Muito grande' }
];

const DISCREET_OPTIONS: { value: DiscreetMode; label: string }[] = [
  { value: 'off', label: 'Desligado' },
  { value: 'on', label: 'Ligado' },
  { value: 'auto', label: 'Automático' }
];

const LAYOUT_OPTIONS: { value: FocusLayout; label: string }[] = [
  { value: 'list', label: 'Lista' },
  { value: 'bento', label: 'Bento' },
  { value: 'gallery', label: 'Capas' }
];

const MOTION_OPTIONS: { value: MotionPref; label: string }[] = [
  { value: 'system', label: 'Sistema' },
  { value: 'reduce', label: 'Reduzido' },
  { value: 'full', label: 'Completo' }
];

const THEME_OPTIONS: { value: ThemePref; label: string }[] = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Escuro' },
  { value: 'system', label: 'Sistema' }
];

type Confirm = 'device' | 'account' | null;

/** Telas das Configurações: o menu principal e uma subtela por categoria */
type SettingsView =
  | 'main'
  | 'account'
  | 'notifications'
  | 'privacy'
  | 'appearance'
  | 'habits'
  | 'integrations'
  | 'data'
  | 'about'
  | 'help'
  | 'policy';

const CARD = 'space-y-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 p-4';

const labelOf = <T extends string>(options: { value: T; label: string }[], value: T): string =>
  options.find((o) => o.value === value)?.label ?? '';

/** Linha do menu principal: ícone, nome da categoria e um resumo do estado atual */
const CategoryRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  summary: string;
  onClick: () => void;
  buttonRef?: React.Ref<HTMLButtonElement>;
}> = ({ icon, title, summary, onClick, buttonRef }) => (
  <button
    ref={buttonRef}
    type="button"
    onClick={onClick}
    className="w-full min-h-[56px] flex items-center gap-3 px-3 py-2.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors"
  >
    <span aria-hidden="true" className="w-9 h-9 shrink-0 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-center">
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium">{title}</span>
      <span className="block text-[11px] text-zinc-600 dark:text-zinc-400 truncate">{summary}</span>
    </span>
    <ChevronRight className="w-4 h-4 shrink-0 text-zinc-400" aria-hidden="true" />
  </button>
);

/** Cabeçalho das subtelas: voltar, título e fechar */
const SubHeader: React.FC<{
  id: string;
  title: string;
  onBack: () => void;
  onClose: () => void;
  backLabel?: string;
  backButtonRef?: React.Ref<HTMLButtonElement>;
}> = ({
  id,
  title,
  onBack,
  onClose,
  backLabel = 'Voltar às configurações',
  backButtonRef
}) => (
  <div className="flex items-center gap-2 pb-3 mb-4 border-b border-zinc-200/80 dark:border-zinc-800">
    <button ref={backButtonRef} type="button" onClick={onBack} className="w-11 h-11 -ml-2 flex items-center justify-center rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label={backLabel}>
      <ArrowLeft className="w-4 h-4" />
    </button>
    <h3 id={id} className="text-sm font-semibold tracking-tight flex-1">{title}</h3>
    <button type="button" onClick={onClose} className="w-11 h-11 -mr-2 flex items-center justify-center rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Fechar">
      <X className="w-4 h-4" />
    </button>
  </div>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const { user, themePref, setThemePref, loginWithGoogle, logout, deleteAccount, clearDeviceData, showToast } = useHabits();
  const { settings, updateSettings } = useSettings();
  const { enabled: calendarEnabled } = useCalendar();
  const lock = useAppLock();
  const [view, setView] = useState<SettingsView>('main');
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [permission, setPermission] = useState(getPermission());
  const [exactAlarmGranted, setExactAlarmGranted] = useState<boolean>(true);
  const prevViewRef = useRef<SettingsView>('main');
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRefs = useRef<Partial<Record<SettingsView, HTMLButtonElement | null>>>({});

  const setTriggerRef = (target: SettingsView) => (el: HTMLButtonElement | null) => {
    triggerRefs.current[target] = el;
  };

  useEffect(() => {
    if (!isOpen) {
      prevViewRef.current = 'main';
      return;
    }
    const prev = prevViewRef.current;
    prevViewRef.current = view;
    if (prev === view) return;

    if (view === 'main' || (view === 'about' && (prev === 'help' || prev === 'policy'))) {
      triggerRefs.current[prev]?.focus();
      return;
    }
    backButtonRef.current?.focus();
  }, [isOpen, view]);

  useEffect(() => {
    if (!isOpen || !Capacitor.isNativePlatform()) return;
    let alive = true;
    const refreshNativePermissions = () => {
      void checkNativeExactAlarm().then((ok) => alive && setExactAlarmGranted(ok));
      void refreshNativePermission().then((p) => alive && setPermission(p));
    };
    refreshNativePermissions();
    document.addEventListener('visibilitychange', refreshNativePermissions);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', refreshNativePermissions);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isGoogle = Boolean(user);
  const close = () => {
    setView('main');
    setConfirm(null);
    onClose();
  };

  const checkUpdatesNow = async () => {
    setCheckingUpdate(true);
    setLastUpdateCheckAt(Date.now());
    const latest = await fetchLatestRelease();
    setCheckingUpdate(false);
    if (!latest) {
      showToast('Não foi possível verificar atualizações agora.');
      return;
    }
    if (isNewerVersion(__APP_VERSION__, latest.version)) {
      close();
      dispatchShowUpdateNotice(latest);
    } else {
      showToast('Você está na versão mais recente.');
    }
  };

  // Notificações do navegador exigem permissão explícita
  const ensurePermission = async (): Promise<boolean> => {
    const current = await (getPermission() === 'granted' ? Promise.resolve('granted' as const) : requestPermission());
    setPermission(current);
    if (current === 'granted') return true;
    showToast(
      current === 'unsupported'
        ? 'Este navegador não suporta notificações.'
        : 'Permissão negada. Libere as notificações nas configurações do navegador.'
    );
    return false;
  };

  // Avisos do app por push (Firebase Cloud Messaging): ligar pede permissão e registra este aparelho
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [pushAvailable, setPushAvailable] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    if (!isOpen || !isPushConfigured()) {
      setPushAvailable(false);
      return;
    }
    let alive = true;
    void isPushSupported().then((ok) => alive && setPushAvailable(ok));
    return () => {
      alive = false;
    };
  }, [isOpen]);
  const togglePush = async (next: boolean) => {
    if (pushBusy) return;
    if (!next) {
      setPushBusy(true);
      await disablePush();
      setPushToken(null);
      updateSettings({ pushEnabled: false });
      setPushBusy(false);
      return;
    }
    setPushBusy(true);
    const result = await enablePush();
    setPushBusy(false);
    if (result.ok) {
      setPushToken(result.token);
      updateSettings({ pushEnabled: true });
      showToast('Avisos do app ativados.');
    } else {
      updateSettings({ pushEnabled: false });
      showToast(PUSH_FAILURE_MESSAGE[result.reason]);
    }
  };
  const copyPushToken = async () => {
    if (!pushToken) return;
    try {
      await navigator.clipboard.writeText(pushToken);
      showToast('Token copiado.');
    } catch {
      showToast('Não foi possível copiar. Selecione o texto e copie manualmente.');
    }
  };

  const toggleReminder = async (next: boolean) => {
    if (next && !(await ensurePermission())) return;
    updateSettings({ reminderEnabled: next });
  };

  const togglePomoAlerts = async (next: boolean) => {
    if (next && getPermission() !== 'granted') {
      // O alerta é opcional: o app segue funcionando com toast/som caso a permissão seja negada
      await ensurePermission();
    }
    updateSettings({ pomoAlerts: next });
  };

  const sendTest = async () => {
    if (!(await ensurePermission())) return;
    const ok = await showSystemNotification('MONO // HABITS', 'Notificações funcionando.', 'test');
    showToast(ok ? 'Notificação de teste enviada.' : 'Não foi possível exibir a notificação.');
  };

  const exportData = () => {
    const blob = new Blob([JSON.stringify(exportLocalData(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mono-habits-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Dados exportados.');
  };

  const runDeleteAccount = async () => {
    setBusy(true);
    await deleteAccount(); // recarrega a página em caso de sucesso
    setBusy(false);
    setConfirm(null);
  };

  const back = () => {
    setConfirm(null);
    setView(view === 'help' || view === 'policy' ? 'about' : 'main');
  };

  if (view === 'help') {
    return (
      <ModalShell labelledBy="help-title" onClose={close} onBack={back} widthClass="sm:max-w-lg">
        <SubHeader id="help-title" title="Perguntas e glossário" onBack={back} onClose={close} backLabel="Voltar para Ajuda e sobre" backButtonRef={backButtonRef} />
        <HelpView />
      </ModalShell>
    );
  }

  if (view === 'policy') {
    return (
      <ModalShell labelledBy="policy-title" onClose={close} onBack={back} widthClass="sm:max-w-lg">
        <SubHeader id="policy-title" title="Política de Privacidade" onBack={back} onClose={close} backLabel="Voltar para Ajuda e sobre" backButtonRef={backButtonRef} />
        <PrivacyContent />
        <p className="pt-4 text-[11px] text-zinc-600 dark:text-zinc-400">
          Link público: <a href="/privacidade" className="underline">/privacidade</a>
        </p>
      </ModalShell>
    );
  }

  if (view === 'account') {
    return (
      <ModalShell labelledBy="account-title" onClose={close} onBack={back}>
        <SubHeader id="account-title" title="Conta e sincronização" onBack={back} onClose={close} backButtonRef={backButtonRef} />
        <section className={CARD}>
          {isGoogle && user && (
            <div className="flex items-center gap-3">
              <Avatar photoURL={user.photoURL} name={user.displayName || user.email} className="w-12 h-12" />
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{user.displayName || 'Conta Google'}</p>
                {user.email && <p className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 truncate">{user.email}</p>}
              </div>
            </div>
          )}

          <div className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80 font-mono text-xs flex items-center justify-between gap-2">
            <span className="opacity-60 text-[11px]">STATUS:</span>
            <span className="font-semibold flex items-center gap-1.5">
              {isGoogle ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-zinc-400" />
                  CONECTADO COM GOOGLE
                </>
              ) : isFirebaseConfigured ? (
                'MODO LOCAL'
              ) : (
                'MODO LOCAL OFFLINE'
              )}
            </span>
          </div>

          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {isGoogle
              ? 'Seus hábitos e check-ins estão sincronizados com sua conta Google em todos os seus dispositivos.'
              : isFirebaseConfigured
              ? 'Conecte sua Conta Google para acessar seus hábitos de qualquer dispositivo e manter um backup permanente.'
              : 'Você está no modo local: tudo fica salvo apenas neste navegador.'}
          </p>

          {isGoogle ? (
            <button type="button" onClick={logout} className={`${BTN} w-full`}>
              <LogOut className="w-3.5 h-3.5" />
              Sair da conta
            </button>
          ) : (
            <button type="button" onClick={loginWithGoogle} className={`${BTN_PRIMARY} w-full`}>
              <UserCheck className="w-4 h-4" />
              Conectar com Google
            </button>
          )}
        </section>
      </ModalShell>
    );
  }

  if (view === 'notifications') {
    return (
      <ModalShell labelledBy="notifications-title" onClose={close} onBack={back}>
        <SubHeader id="notifications-title" title="Notificações" onBack={back} onClose={close} backButtonRef={backButtonRef} />
        <div className="space-y-4">
          <section className={CARD}>
            <SectionTitle icon={<Bell className="w-3.5 h-3.5" />}>Lembretes</SectionTitle>
            <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
              <Switch
                label="Lembrete diário"
                description="Avisa quantos hábitos ainda faltam hoje, sem mostrar os nomes. O horário de cada hábito se define ao editá-lo."
                checked={settings.reminderEnabled}
                onChange={toggleReminder}
              />
              {settings.reminderEnabled && (
                <div className="flex items-center justify-between gap-4 py-2">
                  <label htmlFor="reminder-time" className="text-xs font-medium">Horário do lembrete</label>
                  <input
                    id="reminder-time"
                    type="time"
                    value={settings.reminderTime}
                    onChange={(e) => isValidTime(e.target.value) && updateSettings({ reminderTime: e.target.value })}
                    className="min-h-[44px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs font-mono"
                  />
                </div>
              )}
              {settings.reminderEnabled && (
                <Switch
                  label="Resumo semanal no domingo"
                  description="Acrescenta ao lembrete de domingo a taxa da semana. Sem nomes de hábitos."
                  checked={settings.weeklySummaryInReminder}
                  onChange={(weeklySummaryInReminder) => updateSettings({ weeklySummaryInReminder })}
                />
              )}
              <Switch
                label="Aviso de fim do Pomo"
                description="Notificação do sistema quando o app estiver em segundo plano."
                checked={settings.pomoAlerts}
                onChange={togglePomoAlerts}
              />
            </div>

            {Capacitor.isNativePlatform() && (
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-zinc-200/70 dark:border-zinc-800/80">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs font-medium">Lembretes no horário exato</p>
                    <span className="inline-flex items-center rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-700 dark:text-zinc-300">
                      {exactAlarmGranted ? 'Ativado' : 'Desativado'}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                    {exactAlarmGranted
                      ? 'Os lembretes e o fim do Pomo disparam no horário exato, mesmo com o app fechado.'
                      : 'Sem essa permissão, o Android pode atrasar os lembretes e o fim do Pomo.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await openNativeExactAlarmSetting();
                    setExactAlarmGranted(ok);
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-zinc-300 dark:border-zinc-700 text-xs font-medium shrink-0 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  {exactAlarmGranted ? 'Gerenciar' : 'Permitir'}
                </button>
              </div>
            )}
          </section>

          {isPushConfigured() && (
            <section className={CARD}>
              <SectionTitle icon={<RefreshCw className="w-3.5 h-3.5" />}>Novidades</SectionTitle>
              <Switch
                label="Novidades do app (push)"
                description={
                  pushAvailable
                    ? 'Receba avisos ocasionais sobre novas versões e funções. Você pode desligar quando quiser.'
                    : 'Este aparelho ou navegador não suporta avisos por push.'
                }
                checked={settings.pushEnabled && pushAvailable}
                onChange={togglePush}
              />
              {settings.pushEnabled && pushToken && (
                <details className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3">
                  <summary className="min-h-[44px] flex items-center text-xs font-medium cursor-pointer">Token deste aparelho (para testes)</summary>
                  <div className="space-y-2 pb-3">
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Use no Console do Firebase (Cloud Messaging) em "Enviar mensagem de teste".
                    </p>
                    <input readOnly value={pushToken} aria-label="Token FCM" onFocus={(e) => e.currentTarget.select()} className="w-full min-h-[44px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-[11px] font-mono" />
                    <button type="button" onClick={copyPushToken} className={`${BTN} w-full`}>Copiar token</button>
                  </div>
                </details>
              )}
            </section>
          )}

          <details className="group rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3">
            <summary className="min-h-[44px] flex items-center justify-between cursor-pointer text-xs font-medium list-none [&::-webkit-details-marker]:hidden">
              Como funcionam os lembretes
              <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="space-y-2 pb-3">
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                {permission === 'denied'
                  ? 'As notificações estão bloqueadas. Libere nas configurações do sistema/navegador para receber avisos.'
                  : permission === 'unsupported'
                  ? 'Este navegador não suporta notificações do sistema.'
                  : Capacitor.isNativePlatform()
                  ? 'No app Android, os lembretes dos próximos 7 dias e o fim do Pomo são agendados no sistema e funcionam mesmo com o app fechado.'
                  : 'Na web, os lembretes funcionam com o app aberto ou instalado e ativo em segundo plano (no app Android, funcionam mesmo fechado). No iPhone, instale o app na tela de início.'}
              </p>
              {permission !== 'unsupported' && !Capacitor.isNativePlatform() && (
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Não usamos servidor de push: na web, se o navegador encerrar o app, o lembrete não é enviado. Quando
                  falta apenas 1 hábito, a notificação traz o botão "Marcar como feito" (no navegador Android; o iPhone não
                  mostra botões). O hábito é marcado assim que o app abrir, se ele não estiver aberto.
                </p>
              )}
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Com o bloqueio por PIN ou o Modo discreto ligados, os avisos nunca mostram nomes de hábitos.
              </p>
            </div>
          </details>
          {permission !== 'unsupported' && (
            <button type="button" onClick={sendTest} className={`${BTN} w-full`}>
              <Bell className="w-3.5 h-3.5" />
              Enviar notificação de teste
            </button>
          )}
        </div>
      </ModalShell>
    );
  }

  if (view === 'privacy') {
    return (
      <ModalShell labelledBy="privacy-title" onClose={close} onBack={back}>
        <SubHeader id="privacy-title" title="Privacidade e bloqueio" onBack={back} onClose={close} backButtonRef={backButtonRef} />
        <div className="space-y-4">
          <LockSettings />

          <section className={CARD}>
            <SectionTitle icon={<EyeOff className="w-3.5 h-3.5" />}>Modo discreto</SectionTitle>
            <div className="space-y-1.5">
              <Segmented label="Modo discreto" value={settings.discreetMode} options={DISCREET_OPTIONS} onChange={(discreetMode) => updateSettings({ discreetMode })} />
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Oculta os nomes (e descrições) de todos os hábitos, nas telas e nos avisos. O botão de olho no topo alterna na hora, até você recarregar o app.
              </p>
            </div>
            {settings.discreetMode === 'auto' && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="discreet-from" className="text-xs font-medium">Das</label>
                  <input
                    id="discreet-from"
                    type="time"
                    value={settings.discreetFrom}
                    onChange={(e) => isValidTime(e.target.value) && updateSettings({ discreetFrom: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="discreet-to" className="text-xs font-medium">Até</label>
                  <input
                    id="discreet-to"
                    type="time"
                    value={settings.discreetTo}
                    onChange={(e) => isValidTime(e.target.value) && updateSettings({ discreetTo: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs font-mono"
                  />
                </div>
                <p className="col-span-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                  A janela pode passar da meia-noite (ex.: 22:00 até 07:00). É reavaliada a cada 30 s e quando você volta ao app.
                </p>
              </div>
            )}
          </section>

          <p className="px-1 text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Fora do app: com o PIN ou o Modo discreto ligados, o widget mostra só o progresso do dia (sem a lista) e as
            notificações não mostram nomes de hábitos.
          </p>

          {!Capacitor.isNativePlatform() && (
            <section className={CARD}>
              <SectionTitle icon={<ShieldCheck className="w-3.5 h-3.5" />}>Estatísticas</SectionTitle>
              <Switch
                label="Estatísticas de uso anônimas"
                description={
                  isDoNotTrack(typeof navigator !== 'undefined' ? navigator : undefined)
                    ? 'Desativadas: seu navegador está com "Não rastrear" ligado.'
                    : 'Ajuda a melhorar o app. Só contagens de uso, nunca nomes de hábitos, notas ou dados da conta. Desligado por padrão.'
                }
                checked={settings.analyticsEnabled}
                onChange={(analyticsEnabled) => updateSettings({ analyticsEnabled })}
              />
            </section>
          )}
        </div>
      </ModalShell>
    );
  }

  if (view === 'appearance') {
    return (
      <ModalShell labelledBy="appearance-title" onClose={close} onBack={back}>
        <SubHeader id="appearance-title" title="Aparência e acessibilidade" onBack={back} onClose={close} backButtonRef={backButtonRef} />
        <div className="space-y-4">
          <section className={CARD}>
            <SectionTitle icon={<LayoutGrid className="w-3.5 h-3.5" />}>Layout</SectionTitle>
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Layout dos hábitos no Foco</p>
              <Segmented label="Layout dos hábitos no Foco" value={settings.focusLayout} options={LAYOUT_OPTIONS} onChange={(focusLayout) => updateSettings({ focusLayout })} />
              <div aria-hidden="true" className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3">
                <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-2">Prévia</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {settings.focusLayout === 'gallery' ? (
                    <>
                      {[0, 1].map((n) => (
                        <div key={n} className="rounded-lg border border-zinc-300 dark:border-zinc-700 overflow-hidden">
                          <div className="h-9 bg-zinc-300 dark:bg-zinc-700" />
                          <div className="h-4 bg-zinc-50 dark:bg-zinc-900" />
                        </div>
                      ))}
                    </>
                  ) : settings.focusLayout === 'bento' ? (
                    <>
                      <div className="col-span-2 h-10 rounded-lg border border-zinc-500 bg-zinc-200 dark:bg-zinc-800" />
                      <div className="h-8 rounded-lg border border-zinc-300 dark:border-zinc-700" />
                      <div className="h-8 rounded-lg border border-zinc-300 dark:border-zinc-700" />
                    </>
                  ) : (
                    <>
                      {[0, 1, 2].map((n) => (
                        <div key={n} className="col-span-2 h-6 rounded-lg border border-zinc-300 dark:border-zinc-700 flex items-center gap-1.5 px-1.5">
                          <span className="w-2.5 h-2.5 rounded-sm border border-zinc-400" />
                          <span className="h-1.5 w-1/3 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Hábitos destacados (até 2, ao editar um hábito) ficam fixados no topo; no Bento e em Capas ocupam a largura toda. Em Capas, cada hábito vira um cartão com a imagem em destaque.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Tema</p>
              <Segmented label="Tema" value={themePref} options={THEME_OPTIONS} onChange={setThemePref} />
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                “Sistema” segue o tema do seu aparelho. O botão de sol/lua no topo continua funcionando como atalho.
              </p>
            </div>
          </section>

          <section className={CARD}>
            <SectionTitle icon={<Accessibility className="w-3.5 h-3.5" />}>Acessibilidade</SectionTitle>
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Tamanho do texto</p>
              <Segmented label="Tamanho do texto" value={settings.textSize} options={TEXT_OPTIONS} onChange={(textSize) => updateSettings({ textSize })} />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Animações</p>
              <Segmented label="Animações" value={settings.motion} options={MOTION_OPTIONS} onChange={(motion) => updateSettings({ motion })} />
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                “Sistema” segue a preferência de movimento reduzido do seu aparelho.
              </p>
            </div>
            <Switch
              label="Alto contraste"
              description="Reforça textos secundários e bordas."
              checked={settings.highContrast}
              onChange={(highContrast) => updateSettings({ highContrast })}
            />
          </section>
        </div>
      </ModalShell>
    );
  }

  if (view === 'habits') {
    return (
      <ModalShell labelledBy="habits-title" onClose={close} onBack={back}>
        <SubHeader id="habits-title" title="Hábitos e ofensiva" onBack={back} onClose={close} backButtonRef={backButtonRef} />
        <div className="space-y-4">
          <section className={CARD}>
            <SectionTitle icon={<Flame className="w-3.5 h-3.5" />}>Ofensiva</SectionTitle>
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Dias de graça por hábito, por mês</p>
              <Segmented
                label="Dias de graça por mês"
                value={String(settings.graceDaysPerMonth) as '0' | '1' | '2'}
                options={GRACE_OPTIONS}
                onChange={(value) => updateSettings({ graceDaysPerMonth: Number(value) as 0 | 1 | 2 })}
              />
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Um dia de graça perdoa um dia perdido (dos últimos 7) sem quebrar a ofensiva. Ele não conta como
                concluído nem soma à ofensiva, e a cota é por hábito, em cada mês.
              </p>
            </div>
          </section>

          <section className={CARD}>
            <SectionTitle icon={<CheckCircle2 className="w-3.5 h-3.5" />}>Ao concluir</SectionTitle>
            <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
              <Switch label="Som ao concluir" checked={settings.sound} onChange={(sound) => updateSettings({ sound })} />
              <Switch label="Vibração ao concluir" checked={settings.vibration} onChange={(vibration) => updateSettings({ vibration })} />
            </div>
          </section>
        </div>
      </ModalShell>
    );
  }

  if (view === 'integrations') {
    return (
      <ModalShell labelledBy="integrations-title" onClose={close} onBack={back}>
        <SubHeader id="integrations-title" title="Integrações" onBack={back} onClose={close} backButtonRef={backButtonRef} />
        <div className="space-y-4">
          <GoogleTasksSettingsSection />
          <GoogleCalendarSettingsSection />
        </div>
      </ModalShell>
    );
  }

  if (view === 'data') {
    return (
      <ModalShell labelledBy="data-title" onClose={close} onBack={back}>
        <SubHeader id="data-title" title="Dados" onBack={back} onClose={close} backButtonRef={backButtonRef} />
        <div className="space-y-4">
          <section className={CARD}>
            <SectionTitle icon={<Download className="w-3.5 h-3.5" />}>Backup</SectionTitle>
            <button type="button" onClick={exportData} className={`${BTN} w-full`}>
              <Download className="w-3.5 h-3.5" />
              Exportar meus dados (JSON)
            </button>
          </section>

          <section className={CARD}>
            <SectionTitle icon={<Trash2 className="w-3.5 h-3.5" />}>Apagar</SectionTitle>
            {confirm === null && (
              <>
                <button type="button" onClick={() => setConfirm('device')} className={`${BTN} w-full`}>
                  <Trash2 className="w-3.5 h-3.5" />
                  Apagar dados deste dispositivo
                </button>
                {isFirebaseConfigured && user && (
                  <button type="button" onClick={() => setConfirm('account')} className={`${BTN} w-full`}>
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir conta e dados na nuvem
                  </button>
                )}
              </>
            )}

            {confirm && (
              <div role="alertdialog" aria-labelledby="confirm-text" className="p-4 rounded-2xl border border-zinc-950 dark:border-zinc-50 space-y-3">
                <p id="confirm-text" className="text-xs leading-relaxed">
                  {confirm === 'device'
                    ? 'Isso apaga hábitos, check-ins e sessões do Pomo salvos neste navegador. Dados já sincronizados com a nuvem não são afetados e voltarão ao entrar na conta.'
                    : 'Isso exclui permanentemente sua conta e todos os hábitos, check-ins e sessões na nuvem, além dos dados deste dispositivo. Não pode ser desfeito.'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={busy} onClick={() => setConfirm(null)} className={BTN}>
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={confirm === 'device' ? clearDeviceData : runDeleteAccount}
                    className={`${BTN_PRIMARY} disabled:opacity-50`}
                  >
                    {busy ? 'Excluindo…' : confirm === 'device' ? 'Apagar' : 'Excluir tudo'}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </ModalShell>
    );
  }

  if (view === 'about') {
    return (
      <ModalShell labelledBy="about-title" onClose={close} onBack={back}>
        <SubHeader id="about-title" title="Ajuda e sobre" onBack={back} onClose={close} backButtonRef={backButtonRef} />
        <section className={CARD}>
          <button ref={setTriggerRef('help')} type="button" onClick={() => setView('help')} className={`${BTN} w-full justify-between`}>
            <span className="flex items-center gap-2">
              <HelpCircle className="w-3.5 h-3.5" />
              Perguntas e glossário
            </span>
            <span aria-hidden="true">›</span>
          </button>
          <button ref={setTriggerRef('policy')} type="button" onClick={() => setView('policy')} className={`${BTN} w-full justify-between`}>
            <span className="flex items-center gap-2">
              <FileText className="w-3.5 h-3.5" />
              Política de Privacidade
            </span>
            <span aria-hidden="true">›</span>
          </button>
          <p className="pt-1 text-center text-[11px] text-zinc-600 dark:text-zinc-400">
            <AboutLink className="inline-flex items-center min-h-[44px] px-2 underline underline-offset-2 hover:text-zinc-950 dark:hover:text-zinc-50">
              Sobre o MONO // HABITS
            </AboutLink>
          </p>
          {Capacitor.isNativePlatform() && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs font-mono text-zinc-600 dark:text-zinc-400">Versão {__APP_VERSION__}</span>
              <button type="button" disabled={checkingUpdate} onClick={checkUpdatesNow} className={`${BTN} disabled:opacity-50`}>
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                {checkingUpdate ? 'Verificando…' : 'Verificar atualizações'}
              </button>
            </div>
          )}
        </section>
      </ModalShell>
    );
  }

  // Menu principal: a conta no topo e as categorias com um resumo do estado atual
  const notificationsSummary = [
    settings.reminderEnabled ? `Lembrete diário às ${settings.reminderTime}` : 'Lembrete diário desligado',
    settings.pomoAlerts ? 'aviso do Pomo' : null
  ]
    .filter(Boolean)
    .join(' · ');
  const privacySummary = [
    lock.enabled ? 'PIN ligado' : 'Sem PIN',
    `Modo discreto: ${labelOf(DISCREET_OPTIONS, settings.discreetMode).toLowerCase()}`
  ].join(' · ');
  const appearanceSummary = [
    `Layout ${labelOf(LAYOUT_OPTIONS, settings.focusLayout).toLowerCase()}`,
    `texto ${labelOf(TEXT_OPTIONS, settings.textSize).toLowerCase()}`,
    settings.highContrast ? 'alto contraste' : null
  ]
    .filter(Boolean)
    .join(' · ');
  const habitsSummary = [
    settings.graceDaysPerMonth === 0
      ? 'Sem dias de graça'
      : `${settings.graceDaysPerMonth} ${settings.graceDaysPerMonth === 1 ? 'dia' : 'dias'} de graça por mês`,
    settings.sound || settings.vibration ? [settings.sound && 'som', settings.vibration && 'vibração'].filter(Boolean).join(' e ') : 'sem som'
  ].join(' · ');
  const integrationsSummary = formatIntegrationsSummary({
    googleTasksConnected: Boolean(settings.googleTasks),
    googleCalendarConnected: calendarEnabled
  });

  return (
    <ModalShell labelledBy="settings-title" onClose={close}>
      <div className="space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-200/80 dark:border-zinc-800">
          <h3 id="settings-title" className="text-base font-semibold tracking-tight">Configurações</h3>
          <button type="button" onClick={close} className="w-11 h-11 -mr-2 flex items-center justify-center rounded-xl opacity-70 hover:opacity-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors" aria-label="Fechar configurações">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Conta */}
        <button
          ref={setTriggerRef('account')}
          type="button"
          onClick={() => setView('account')}
          className="w-full flex items-center gap-3 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors"
        >
          {isGoogle && user ? (
            <Avatar photoURL={user.photoURL} name={user.displayName || user.email} className="w-11 h-11" />
          ) : (
            <span aria-hidden="true" className="w-11 h-11 shrink-0 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex items-center justify-center">
              <Cloud className="w-4 h-4" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold truncate">
              {isGoogle && user ? user.displayName || 'Conta Google' : 'Conta e sincronização'}
            </span>
            <span className="block text-[11px] text-zinc-600 dark:text-zinc-400 truncate">
              {isGoogle ? 'Conectado com Google · sincronizado' : isFirebaseConfigured ? 'Modo local · toque para conectar com Google' : 'Modo local offline'}
            </span>
          </span>
          <ChevronRight className="w-4 h-4 shrink-0 text-zinc-400" aria-hidden="true" />
        </button>

        <nav aria-label="Categorias das configurações" className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 overflow-hidden divide-y divide-zinc-200/70 dark:divide-zinc-800">
          <CategoryRow buttonRef={setTriggerRef('notifications')} icon={<Bell className="w-4 h-4" />} title="Notificações" summary={notificationsSummary} onClick={() => setView('notifications')} />
          <CategoryRow buttonRef={setTriggerRef('privacy')} icon={<Lock className="w-4 h-4" />} title="Privacidade e bloqueio" summary={privacySummary} onClick={() => setView('privacy')} />
          <CategoryRow buttonRef={setTriggerRef('appearance')} icon={<LayoutGrid className="w-4 h-4" />} title="Aparência e acessibilidade" summary={appearanceSummary} onClick={() => setView('appearance')} />
          <CategoryRow buttonRef={setTriggerRef('habits')} icon={<Flame className="w-4 h-4" />} title="Hábitos e ofensiva" summary={habitsSummary} onClick={() => setView('habits')} />
          <CategoryRow buttonRef={setTriggerRef('integrations')} icon={<Link2 className="w-4 h-4" />} title="Integrações" summary={integrationsSummary} onClick={() => setView('integrations')} />
        </nav>

        <nav aria-label="Dados e ajuda" className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 overflow-hidden divide-y divide-zinc-200/70 dark:divide-zinc-800">
          <CategoryRow buttonRef={setTriggerRef('data')} icon={<Database className="w-4 h-4" />} title="Dados" summary="Exportar, apagar ou excluir a conta" onClick={() => setView('data')} />
          <CategoryRow
            buttonRef={setTriggerRef('about')}
            icon={<HelpCircle className="w-4 h-4" />}
            title="Ajuda e sobre"
            summary={Capacitor.isNativePlatform() ? `Perguntas, privacidade · versão ${__APP_VERSION__}` : 'Perguntas, glossário e política de privacidade'}
            onClick={() => setView('about')}
          />
        </nav>
      </div>
    </ModalShell>
  );
};
