import { useEffect, useState } from 'react';

/**
 * Observa uma media query CSS via `window.matchMedia`.
 * Retorna `false` em ambientes sem `matchMedia` (SSR/testes node) para manter o padrão mobile-first.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);

    setMatches(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    // Fallback para WebViews antigos
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, [query]);

  return matches;
}

/** Breakpoint desktop alinhado ao `lg:` do Tailwind (>= 1024px) */
export const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';
