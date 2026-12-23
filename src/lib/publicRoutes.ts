/**
 * Rotas públicas servidas como HTML estático (sem exigir JavaScript nem login).
 * Usadas no build (geração de sobre.html / privacidade.html), no Service Worker (denylist)
 * e no roteamento do app.
 */
export const PUBLIC_STATIC_ROUTES = ['/sobre', '/privacidade'] as const;

export type PublicStaticRoute = (typeof PUBLIC_STATIC_ROUTES)[number];

/** URL pública da página /sobre (usada no Android para abrir fora da WebView) */
export const ABOUT_PATH = '/sobre';
export const ABOUT_PUBLIC_URL = 'https://mono-habits.web.app/sobre';

/**
 * Resolve o destino e atributos do link para /sobre conforme o ambiente:
 * - No Android (Capacitor), abre a URL pública no navegador do sistema para não recarregar o app.
 * - Na web, abre em nova aba para não interromper um Pomo em andamento.
 */
export function resolveAboutLinkTarget(isNative: boolean): {
  href: string;
  target?: '_blank';
  rel?: 'noopener noreferrer';
  external: boolean;
} {
  if (isNative) {
    return { href: ABOUT_PUBLIC_URL, external: true };
  }
  return {
    href: ABOUT_PATH,
    target: '_blank',
    rel: 'noopener noreferrer',
    external: false
  };
}

/** Remove barras finais para comparar caminhos com ou sem trailing slash */
export function normalizePathname(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

/** Retorna true quando o caminho corresponde a uma página pública estática */
export function isPublicStaticPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  return (PUBLIC_STATIC_ROUTES as readonly string[]).includes(normalized);
}

/** Padrões para o denylist do NavigationRoute do Service Worker (não cair no index.html) */
export const STATIC_ROUTE_DENYLIST: RegExp[] = [
  /^\/__\//,
  /^\/sobre(\/|\.html)?$/,
  /^\/privacidade(\/|\.html)?$/
];
