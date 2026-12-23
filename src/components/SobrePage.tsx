import React from 'react';
import {
  PRIVACY_CONTACT_EMAIL,
  PRIVACY_CONTROLLER_LOCATION,
  PRIVACY_CONTROLLER_NAME
} from '@/lib/privacy';

export const REPO_URL = 'https://github.com/raguiohead/mono-habits';
export const GOOGLE_PERMISSIONS_URL = 'https://myaccount.google.com/permissions';
export const GOOGLE_LIMITED_USE_URL =
  'https://developers.google.com/terms/api-services-user-data-policy';

/**
 * Página pública /sobre — renderizada em HTML estático no build (sem JavaScript).
 * Também pode ser exibida diretamente pelo React em desenvolvimento.
 */
export const SobrePage: React.FC = () => (
  <div className="static-page">
    <main className="static-container">
      <header className="static-header">
        <div className="static-brand">
          <svg
            width="36"
            height="36"
            viewBox="0 0 36 36"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="static-logo"
          >
            <rect width="36" height="36" rx="8" className="logo-bg" />
            <rect x="8" y="8" width="9" height="9" rx="2" className="logo-fg" />
            <rect x="19" y="8" width="9" height="9" rx="2" className="logo-fg-muted" />
            <rect x="8" y="19" width="9" height="9" rx="2" className="logo-fg-muted" />
            <rect x="19" y="19" width="9" height="9" rx="2" className="logo-fg" />
          </svg>
          <div>
            <h1 className="static-title">MONO // HABITS</h1>
            <p className="static-subtitle">Rastreador diário de hábitos · local-first</p>
          </div>
        </div>
        <nav className="static-nav" aria-label="Navegação principal">
          <a href="/" className="static-btn static-btn-primary">
            Abrir o app
          </a>
          <a href="/privacidade" className="static-btn">
            Privacidade
          </a>
        </nav>
      </header>

      <section className="static-section" aria-labelledby="sobre-pt">
        <h2 id="sobre-pt">O que é o MONO // HABITS</h2>
        <p>
          O <strong>MONO // HABITS</strong> é um rastreador diário de hábitos estritamente monocromático,
          feito para ajudar você a manter consistência sem distrações. Ele funciona primeiro no seu
          próprio dispositivo (local-first), sem anúncios e sem venda de dados, com versão web/PWA e
          aplicativo Android.
        </p>
        <ul className="static-list">
          <li>
            <strong>Foco diário e consistência:</strong> marque hábitos do dia (sim/não, quantidade,
            tempo ou hábitos a evitar), acompanhe ofensivas, metas de longo prazo e o grafo de
            consistência.
          </li>
          <li>
            <strong>Pomo e tarefas:</strong> temporizador de foco com pausas, lista de tarefas com
            estimativa de pomos e linha do tempo do dia.
          </li>
          <li>
            <strong>Privacidade visual:</strong> modo discreto e bloqueio opcional por PIN ou
            biometria neste aparelho.
          </li>
          <li>
            <strong>Sincronização opcional:</strong> conectar sua Conta Google é opcional e serve
            apenas para sincronizar seus dados entre dispositivos via Google Firebase.
          </li>
        </ul>
      </section>

      <section className="static-section" aria-labelledby="sobre-google">
        <h2 id="sobre-google">Integrações opcionais com o Google</h2>
        <p>
          O aplicativo funciona normalmente sem conectar nenhuma API do Google. Se você decidir ativar
          as integrações em <strong>Configurações &gt; Integrações</strong>, solicitamos apenas o
          acesso necessário para cada recurso:
        </p>
        <div className="static-card-grid">
          <article className="static-card">
            <h3>Google Tarefas (opcional)</h3>
            <p>
              Sincroniza suas tarefas pontuais nos dois sentidos (ler, criar, editar e concluir)
              apenas na lista que você escolher.
            </p>
            <p className="static-mono">
              Escopo: <code>https://www.googleapis.com/auth/tasks</code>
            </p>
          </article>
          <article className="static-card">
            <h3>Google Agenda (opcional, somente leitura)</h3>
            <p>
              Lista suas agendas e exibe os eventos do dia na linha do tempo do Foco, apenas das
              agendas que você selecionar. O app nunca cria, altera ou apaga eventos.
            </p>
            <p className="static-mono">
              Escopos:{' '}
              <code>https://www.googleapis.com/auth/calendar.calendarlist.readonly</code> e{' '}
              <code>https://www.googleapis.com/auth/calendar.events.readonly</code>
            </p>
          </article>
        </div>
        <p className="static-note">
          Os tokens de acesso ficam apenas na memória do dispositivo durante o uso e nunca são salvos
          no armazenamento local nem na nuvem. Você pode desconectar a qualquer momento no app ou
          revogar em{' '}
          <a href={GOOGLE_PERMISSIONS_URL} target="_blank" rel="noopener noreferrer">
            myaccount.google.com/permissions
          </a>
          .
        </p>
      </section>

      <section className="static-section static-en" lang="en" aria-labelledby="sobre-en">
        <h2 id="sobre-en">English Summary</h2>
        <p>
          <strong>MONO // HABITS</strong> is a local-first, monochrome daily habit tracker with a
          focus timer (Pomo), task list, long-term goals, and consistency graph. It works on your
          device without ads or data selling.
        </p>
        <p>
          Google integrations are strictly optional. When enabled by the user,{' '}
          <strong>Google Tasks</strong> (<code>tasks</code>) syncs tasks bidirectionally in a single
          user-selected list, and <strong>Google Calendar</strong> (
          <code>calendar.calendarlist.readonly</code> and <code>calendar.events.readonly</code>)
          reads calendars and day events for the Focus timeline without ever modifying them. OAuth
          access tokens stay only in memory.
        </p>
        <p>
          MONO // HABITS&apos;s use and transfer to any other app of information received from Google
          APIs will adhere to the{' '}
          <a href={GOOGLE_LIMITED_USE_URL} target="_blank" rel="noopener noreferrer">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
      </section>

      <footer className="static-footer">
        <div className="static-links">
          <a href="/">Abrir MONO // HABITS</a>
          <a href="/privacidade">Política de Privacidade</a>
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
            Repositório no GitHub
          </a>
          <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>{PRIVACY_CONTACT_EMAIL}</a>
        </div>
        <p className="static-meta">
          {PRIVACY_CONTROLLER_NAME} ({PRIVACY_CONTROLLER_LOCATION}) · Código aberto sob licença MIT
        </p>
      </footer>
    </main>
  </div>
);
