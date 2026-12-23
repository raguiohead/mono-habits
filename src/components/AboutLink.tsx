import React from 'react';
import { Capacitor } from '@capacitor/core';
import { openExternalUrl } from '@/lib/appUpdate';
import { resolveAboutLinkTarget } from '@/lib/publicRoutes';

interface AboutLinkProps {
  className?: string;
  children: React.ReactNode;
}

/**
 * Link para a página pública /sobre:
 * - Na web: abre em nova aba para não interromper um Pomo em andamento.
 * - No Android (APK): abre https://mono-habits.web.app/sobre fora da WebView,
 *   pois o servidor local do Capacitor devolveria index.html para /sobre.
 */
export const AboutLink: React.FC<AboutLinkProps> = ({ className, children }) => {
  const link = resolveAboutLinkTarget(Capacitor.isNativePlatform());

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (link.external) {
      e.preventDefault();
      openExternalUrl(link.href);
    }
  };

  return (
    <a
      href={link.href}
      target={link.target}
      rel={link.rel}
      onClick={handleClick}
      className={className}
    >
      {children}
    </a>
  );
};
