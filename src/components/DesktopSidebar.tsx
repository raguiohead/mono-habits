import React from 'react';
import {
  Calendar,
  BarChart2,
  Layers,
  Plus,
  Sun,
  Moon,
  Settings,
  Eye,
  EyeOff,
  Play,
  Pause
} from 'lucide-react';
import { Avatar } from './Avatar';
import { LogoMark } from './LogoMark';
import { TomatoIcon } from './TomatoIcon';
import { useHabits } from '@/context/HabitsContext';
import { usePomo } from '@/context/PomoContext';
import { useDiscreet } from '@/context/SettingsContext';
import { KIND_LABEL, formatClock } from '@/lib/pomo';
import { type TabType } from '@/types/habit';

interface DesktopSidebarProps {
  onOpenCreateModal: () => void;
  onOpenSettings: () => void;
}

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  onOpenCreateModal,
  onOpenSettings
}) => {
  const {
    darkMode,
    toggleDarkMode,
    syncState,
    user,
    activeTab,
    setActiveTab,
    activeHabits
  } = useHabits();
  const { status: pomoStatus, kind: pomoKind, remainingSeconds, pause, resume } = usePomo();
  const { active: discreet, toggle: toggleDiscreet } = useDiscreet();

  const syncDot =
    syncState === 'synced' && user
      ? 'bg-zinc-950 dark:bg-zinc-50'
      : syncState === 'connecting'
      ? 'bg-zinc-400 animate-pulse'
      : 'bg-transparent border border-zinc-400';
  const syncLabel =
    syncState === 'synced' && user
      ? 'Nuvem ativa'
      : syncState === 'connecting'
      ? 'Conectando'
      : 'Modo local';

  const navItems: { id: TabType; label: string; icon: React.ReactNode; badge?: string }[] = [
    {
      id: 'today',
      label: 'Foco Diário',
      icon: <Calendar className="w-4 h-4 shrink-0" />
    },
    {
      id: 'stats',
      label: 'Grafo',
      icon: <BarChart2 className="w-4 h-4 shrink-0" />
    },
    {
      id: 'pomo',
      label: 'Pomo',
      icon: (
        <span className="relative shrink-0">
          <TomatoIcon className="w-4 h-4" />
          {pomoStatus === 'running' && (
            <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
          )}
        </span>
      ),
      badge: pomoStatus !== 'idle' ? formatClock(remainingSeconds) : undefined
    },
    {
      id: 'manage',
      label: 'Hábitos & Rotinas',
      icon: <Layers className="w-4 h-4 shrink-0" />,
      badge: activeHabits.length > 0 ? String(activeHabits.length) : undefined
    }
  ];

  return (
    <aside
      data-testid="desktop-sidebar"
      aria-label="Barra lateral de navegação"
      className="hidden lg:flex lg:flex-col lg:w-60 xl:w-64 2xl:w-72 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-r lg:border-zinc-200 dark:lg:border-zinc-800/80 lg:bg-white/75 dark:lg:bg-zinc-950/60 lg:px-4 xl:px-5 lg:py-6 lg:gap-6"
    >
      {/* Marca */}
      <div className="flex items-center gap-3 px-1">
        <LogoMark className="w-9 h-9 shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-tight leading-none whitespace-nowrap">
            MONO // HABITS
          </p>
          <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 mt-1 truncate">
            Consistência Diária
          </p>
        </div>
      </div>

      {/* Ação Primária de Criação */}
      <button
        type="button"
        onClick={onOpenCreateModal}
        aria-label="Criar"
        className="w-full min-h-[44px] px-3.5 rounded-xl bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 text-xs font-medium flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-xs"
      >
        <Plus className="w-4 h-4 stroke-[2.5]" />
        <span>Novo hábito ou tarefa</span>
      </button>

      {/* Navegação Principal */}
      <nav aria-label="Navegação principal" className="flex flex-col gap-1">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full min-h-[42px] px-3 rounded-xl text-xs flex items-center justify-between gap-2.5 border transition-colors ${
                isActive
                  ? 'bg-zinc-900/[0.07] dark:bg-zinc-800/90 border-zinc-200 dark:border-zinc-700/80 text-zinc-950 dark:text-zinc-50 font-semibold shadow-xs'
                  : 'border-transparent text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-zinc-950 dark:hover:text-zinc-50 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge && (
                <span
                  className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md ${
                    isActive
                      ? 'bg-zinc-950 text-zinc-50 dark:bg-zinc-100 dark:text-zinc-950'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Mini Indicador Pomo Ativo (quando o usuário navega para outra aba) */}
      {pomoStatus !== 'idle' && activeTab !== 'pomo' && (
        <div className="p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('pomo')}
              className="text-left min-w-0 group"
            >
              <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                {pomoStatus === 'paused' ? 'Pausado' : KIND_LABEL[pomoKind]}
              </p>
              <p className="text-lg font-bold font-mono tabular-nums tracking-tight group-hover:underline">
                {formatClock(remainingSeconds)}
              </p>
            </button>
            <button
              type="button"
              onClick={pomoStatus === 'running' ? pause : resume}
              aria-label={pomoStatus === 'running' ? 'Pausar temporizador' : 'Retomar temporizador'}
              className="w-9 h-9 rounded-xl bg-zinc-950 text-zinc-50 dark:bg-zinc-50 dark:text-zinc-950 flex items-center justify-center hover:opacity-90 transition-opacity shrink-0"
            >
              {pomoStatus === 'running' ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Rodapé Utilitário */}
      <div className="mt-auto pt-4 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-3">
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={toggleDiscreet}
            aria-pressed={discreet}
            className={`h-10 rounded-xl border flex items-center justify-center transition-colors ${
              discreet
                ? 'border-zinc-950 bg-zinc-950 text-zinc-50 dark:border-zinc-50 dark:bg-zinc-50 dark:text-zinc-950'
                : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
            title={discreet ? 'Modo discreto ligado: mostrar títulos' : 'Modo discreto desligado: ocultar títulos'}
            aria-label={discreet ? 'Desativar modo discreto' : 'Ativar modo discreto'}
          >
            {discreet ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={toggleDarkMode}
            aria-pressed={darkMode}
            className="h-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors"
            title={darkMode ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
            aria-label="Alternar tema"
          >
            {darkMode ? (
              <Sun className="w-4 h-4 text-zinc-300" />
            ) : (
              <Moon className="w-4 h-4 text-zinc-700" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="h-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors"
            title="Configurações"
            aria-label="Configurações"
          >
            <Settings className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          title={`Conta e configurações · ${syncLabel}`}
          aria-label={`Abrir conta e configurações · ${syncLabel}`}
          className="w-full p-2 rounded-xl border border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-zinc-900/40 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors flex items-center gap-2.5 text-left"
        >
          <span className="relative shrink-0">
            <Avatar
              photoURL={user?.photoURL}
              name={user?.displayName || user?.email}
              className="w-8 h-8"
            />
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#FAFAFA] dark:ring-[#09090B] ${syncDot}`}
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-medium truncate text-zinc-900 dark:text-zinc-100">
              {user?.displayName || user?.email || 'Conta local'}
            </span>
            <span className="block text-[10px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
              {syncLabel}
            </span>
          </span>
        </button>
      </div>
    </aside>
  );
};
