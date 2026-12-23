/**
 * Rotas públicas servidas como HTML estático (sem exigir JavaScript nem login).
 * Usadas no build (geração de sobre.html / privacidade.html), no Service Worker (denylist)
 * e no roteamento do app.
 */
export const PUBLIC_STATIC_ROUTES = ['/sobre', '/privacidade'] as const;

export type PublicStaticRoute = (typeof PUBLIC_STATIC_ROUTES)[number];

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
