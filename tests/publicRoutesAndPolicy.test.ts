import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ABOUT_PATH,
  ABOUT_PUBLIC_URL,
  PUBLIC_STATIC_ROUTES,
  STATIC_ROUTE_DENYLIST,
  isPublicStaticPath,
  normalizePathname,
  resolveAboutLinkTarget
} from '@/lib/publicRoutes';
import {
  GOOGLE_LIMITED_USE_URL,
  GOOGLE_PERMISSIONS_URL,
  PRIVACY_POLICY_VERSION,
  PRIVACY_UPDATED_AT
} from '@/lib/privacy';
import { getAcceptedPolicyVersion, setAcceptedPolicyVersion } from '@/lib/storage';
import { SobrePage, REPO_URL } from '@/components/SobrePage';
import { PrivacyPolicyStatic } from '@/components/PrivacyPolicy';

describe('publicRoutes', () => {
  it('inclui /sobre e /privacidade como rotas públicas estáticas', () => {
    expect(PUBLIC_STATIC_ROUTES).toContain('/sobre');
    expect(PUBLIC_STATIC_ROUTES).toContain('/privacidade');
    expect(normalizePathname('/sobre/')).toBe('/sobre');
    expect(normalizePathname('/')).toBe('/');
    expect(isPublicStaticPath('/sobre')).toBe(true);
    expect(isPublicStaticPath('/sobre/')).toBe(true);
    expect(isPublicStaticPath('/privacidade')).toBe(true);
    expect(isPublicStaticPath('/privacidade/')).toBe(true);
    expect(isPublicStaticPath('/')).toBe(false);
    expect(isPublicStaticPath('/sobre-nos')).toBe(false);
  });

  it('resolveAboutLinkTarget abre em nova aba na web e URL pública externa no Android', () => {
    expect(resolveAboutLinkTarget(false)).toEqual({
      href: ABOUT_PATH,
      target: '_blank',
      rel: 'noopener noreferrer',
      external: false
    });
    expect(resolveAboutLinkTarget(true)).toEqual({
      href: ABOUT_PUBLIC_URL,
      external: true
    });
  });

  it('denylist do Service Worker exclui /sobre, /privacidade e /__/ sem bloquear o app', () => {
    const blocked = (path: string) => STATIC_ROUTE_DENYLIST.some((re) => re.test(path));
    expect(blocked('/sobre')).toBe(true);
    expect(blocked('/sobre/')).toBe(true);
    expect(blocked('/sobre.html')).toBe(true);
    expect(blocked('/privacidade')).toBe(true);
    expect(blocked('/privacidade/')).toBe(true);
    expect(blocked('/privacidade.html')).toBe(true);
    expect(blocked('/__/auth/handler')).toBe(true);
    expect(blocked('/')).toBe(false);
    expect(blocked('/?capture=1')).toBe(false);
    expect(blocked('/sobre-extra')).toBe(false);
  });
});

describe('aceite da Política de Privacidade', () => {
  const originalLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  let store = new Map<string, string>();

  beforeEach(() => {
    store = new Map();
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      }
    };
  });

  afterEach(() => {
    (globalThis as { localStorage?: Storage }).localStorage = originalLocalStorage;
  });

  it('exige novo aceite quando a versão salva é anterior à versão vigente', () => {
    expect(PRIVACY_UPDATED_AT).toBe(PRIVACY_POLICY_VERSION);
    setAcceptedPolicyVersion('18 de dezembro de 2026');
    expect(getAcceptedPolicyVersion()).not.toBe(PRIVACY_UPDATED_AT);

    setAcceptedPolicyVersion(PRIVACY_UPDATED_AT);
    expect(getAcceptedPolicyVersion()).toBe(PRIVACY_UPDATED_AT);
  });
});

describe('conteúdo estático de /sobre e /privacidade', () => {
  it('SobrePage contém nome exato, links obrigatórios, resumo em inglês e declaração de uso limitado', () => {
    const html = renderToStaticMarkup(React.createElement(SobrePage));
    expect(html).toContain('MONO // HABITS');
    expect(html).toContain('src="/icon.svg"');
    expect(html).not.toContain('<svg');
    expect(html).toContain('href="/privacidade"');
    expect(html).toContain('href="/"');
    expect(html).toContain(REPO_URL);
    expect(html).toContain(GOOGLE_PERMISSIONS_URL);
    expect(html).toContain(GOOGLE_LIMITED_USE_URL);
    expect(html).toContain('calendar.calendarlist.readonly');
    expect(html).toContain('calendar.events.readonly');
    expect(html).toContain('https://www.googleapis.com/auth/tasks');
    expect(html).toContain('excluir');
    expect(html).toContain('complete, and delete');
    expect(html).toContain('reads list names');
    expect(html).toContain('English Summary');
    expect(html).toContain('Google API Services User Data Policy');
    expect(html).not.toContain('<script');
  });

  it('PrivacyPolicyStatic contém uso limitado, revogação, escopos estreitos e remove Google Fonts', () => {
    const html = renderToStaticMarkup(React.createElement(PrivacyPolicyStatic));
    expect(html).toContain(PRIVACY_POLICY_VERSION);
    expect(html).toContain('calendar.calendarlist.readonly');
    expect(html).toContain('calendar.events.readonly');
    expect(html).toContain('notas, prazo, horário');
    expect(html).toContain('nomes das suas listas');
    expect(html).toContain('excluímos');
    expect(html).toContain('prefs/googleTasks');
    expect(html).toContain('prefs/calendar');
    expect(html).toContain('Google Firebase, atuando como operador');
    expect(html).toContain('Eventos do Google Agenda não passam pelo MCP');
    expect(html).toContain('não vendemos dados');
    expect(html).not.toContain('com ninguém.');
    expect(html).toContain(GOOGLE_PERMISSIONS_URL);
    expect(html).toContain(GOOGLE_LIMITED_USE_URL);
    expect(html).toContain('Google API Services User Data Policy');
    expect(html).toContain('@fontsource');
    expect(html).toContain('mcp/');
    expect(html).not.toContain('carregadas do Google Fonts');
    expect(html).not.toContain('entrega de fontes');
    expect(html).not.toContain('<script');
  });
});
