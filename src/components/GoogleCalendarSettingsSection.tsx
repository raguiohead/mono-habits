import React from 'react';
import { Calendar, RefreshCw, LogOut, AlertCircle, Loader2 } from 'lucide-react';
import { useCalendar } from '@/context/CalendarContext';
import { MAX_CALENDAR_IDS } from '@/lib/googleCalendarApi';
import { SectionTitle, Switch, BTN } from './settingsControls';

function formatLastSync(timestamp?: number): string {
  if (!timestamp) return 'Ainda não sincronizado';
  const diffMinutes = Math.floor((Date.now() - timestamp) / 60_000);
  if (diffMinutes < 1) return 'Atualizado agora';
  if (diffMinutes < 60) return `Atualizado há ${diffMinutes} min`;
  return `Atualizado em ${new Date(timestamp).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  })}`;
}

export const GoogleCalendarSettingsSection: React.FC = () => {
  const {
    enabled,
    calendarIds,
    calendars,
    lastSyncAt,
    isLoadingCalendars,
    isLoadingEvents,
    error,
    connectCalendar,
    refreshCalendars,
    toggleCalendarId,
    disconnectCalendar
  } = useCalendar();

  const busy = isLoadingCalendars || isLoadingEvents;

  const handleToggleIntegration = (next: boolean) => {
    if (busy) return;
    if (next) {
      void connectCalendar();
    } else {
      void disconnectCalendar();
    }
  };

  const activeCount = calendarIds.length;
  const activeSummary =
    activeCount === 1 ? '1 agenda ativa' : `${activeCount} agendas ativas`;

  return (
    <section className="space-y-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 p-4">
      <SectionTitle icon={<Calendar className="w-3.5 h-3.5" />}>
        <span>Google Agenda</span>
        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-zinc-400 dark:border-zinc-600 text-zinc-600 dark:text-zinc-300">
          BETA
        </span>
      </SectionTitle>

      <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
        Veja seus eventos do Google Agenda na linha do tempo do Foco, em modo somente leitura, junto aos hábitos e tarefas do dia.
      </p>

      {!enabled && (
        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
          Recurso em teste. O Google pode exibir um aviso de app não verificado durante a conexão.
        </p>
      )}

      <Switch
        label="Mostrar eventos na visão Dia"
        description={
          enabled
            ? `${activeSummary} · ${formatLastSync(lastSyncAt)}`
            : isLoadingCalendars
              ? 'Conectando conta Google…'
              : 'Conectar conta Google (somente leitura)'
        }
        checked={enabled}
        onChange={handleToggleIntegration}
      />

      {error && (
        <div className="p-3 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/50 dark:bg-red-950/20 text-xs text-red-600 dark:text-red-400 flex items-start gap-2.5 overflow-hidden">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0 space-y-2">
            <p className="break-words leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={() => void (enabled ? refreshCalendars({ interactive: true }) : connectCalendar())}
              disabled={busy}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-600 text-white hover:bg-red-700 transition-colors"
            >
              {enabled ? 'Reconectar Google Agenda' : 'Tentar novamente'}
            </button>
          </div>
        </div>
      )}

      {enabled && (
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
              Agendas exibidas
            </span>
            <span className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              {activeCount}/{MAX_CALENDAR_IDS}
            </span>
          </div>

          {calendars.length > 0 ? (
            <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 px-3.5">
              {calendars.map((cal) => (
                <Switch
                  key={cal.id}
                  label={cal.summary}
                  description={cal.primary ? 'Agenda principal' : cal.description}
                  checked={calendarIds.includes(cal.id)}
                  onChange={() => void toggleCalendarId(cal.id)}
                />
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {isLoadingCalendars
                ? 'Carregando lista de agendas…'
                : 'Toque em "Atualizar agendas" para listar e escolher quais agendas mostrar.'}
            </p>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => void refreshCalendars({ interactive: true })}
              disabled={busy}
              className={`${BTN} w-full`}
            >
              {busy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Atualizando…</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Atualizar agendas</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void disconnectCalendar()}
              disabled={busy}
              className={`${BTN} w-full text-red-600 dark:text-red-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/20`}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Desconectar Google Agenda</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
