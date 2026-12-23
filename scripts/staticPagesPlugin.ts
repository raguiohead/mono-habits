import fs from 'node:fs';
import path from 'node:path';
import type { Plugin, ViteDevServer, PreviewServer } from 'vite';
import { createServer } from 'vite';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const STATIC_CSS = `
:root {
  color-scheme: light dark;
  --bg: #fafafa;
  --surface: #ffffff;
  --surface-muted: #f4f4f5;
  --fg: #09090b;
  --fg-muted: #52525b;
  --border: #e4e4e7;
  --btn-primary-bg: #09090b;
  --btn-primary-fg: #fafafa;
  --btn-primary-hover: #27272a;
  --btn-hover: #f4f4f5;
  --logo-bg: #09090b;
  --logo-fg: #fafafa;
  --logo-fg-muted: #71717a;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #09090b;
    --surface: #18181b;
    --surface-muted: #111113;
    --fg: #fafafa;
    --fg-muted: #a1a1aa;
    --border: #27272a;
    --btn-primary-bg: #fafafa;
    --btn-primary-fg: #09090b;
    --btn-primary-hover: #e4e4e7;
    --btn-hover: #27272a;
    --logo-bg: #fafafa;
    --logo-fg: #09090b;
    --logo-fg-muted: #71717a;
  }
}

*, *::before, *::after {
  box-sizing: border-box;
}

html, body {
  margin: 0;
  padding: 0;
  background-color: var(--bg);
  color: var(--fg);
  font-family: "Inter Variable", Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }
}

.static-page {
  min-height: 100vh;
  background-color: var(--bg);
  color: var(--fg);
}

.static-container {
  max-width: 48rem;
  margin: 0 auto;
  padding: 2rem 1rem 3rem;
}

@media (min-width: 640px) {
  .static-container {
    padding: 3rem 1.5rem 4rem;
  }
}

.static-header {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding-bottom: 1.5rem;
  border-bottom: 1px solid var(--border);
}

@media (min-width: 640px) {
  .static-header {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}

.static-brand {
  display: flex;
  align-items: center;
  gap: 0.875rem;
}

.static-logo {
  flex-shrink: 0;
}

.logo-bg { fill: var(--logo-bg); }
.logo-fg { fill: var(--logo-fg); }
.logo-fg-muted { fill: var(--logo-fg-muted); }

.static-title {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 600;
  letter-spacing: -0.025em;
  line-height: 1.2;
}

.static-subtitle {
  margin: 0.25rem 0 0;
  font-size: 0.75rem;
  font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  color: var(--fg-muted);
}

.static-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.static-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 1rem;
  border-radius: 0.75rem;
  border: 1px solid var(--border);
  background-color: var(--surface);
  color: var(--fg);
  font-size: 0.8125rem;
  font-weight: 500;
  text-decoration: none;
  transition: background-color 150ms ease, border-color 150ms ease;
}

.static-btn:hover {
  background-color: var(--btn-hover);
}

.static-btn:focus-visible,
.static-page a:focus-visible {
  outline: 2px solid var(--fg);
  outline-offset: 2px;
}

.static-btn-primary {
  background-color: var(--btn-primary-bg);
  color: var(--btn-primary-fg);
  border-color: var(--btn-primary-bg);
}

.static-btn-primary:hover {
  background-color: var(--btn-primary-hover);
  border-color: var(--btn-primary-hover);
}

.static-section {
  margin-top: 2rem;
}

.static-section h2 {
  margin: 0 0 0.75rem;
  font-size: 1.0625rem;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.static-section h3 {
  margin: 0 0 0.5rem;
  font-size: 0.9375rem;
  font-weight: 600;
  letter-spacing: -0.015em;
}

.static-section p {
  margin: 0 0 0.75rem;
  font-size: 0.875rem;
  color: var(--fg-muted);
}

.static-section strong {
  color: var(--fg);
}

.static-section a,
.static-footer a {
  color: var(--fg);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.static-list {
  margin: 0.5rem 0 0;
  padding-left: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  font-size: 0.875rem;
  color: var(--fg-muted);
}

.static-card-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 0.75rem;
  margin-top: 1rem;
}

@media (min-width: 640px) {
  .static-card-grid {
    grid-template-columns: 1fr 1fr;
  }
}

.static-card {
  padding: 1rem;
  border-radius: 1rem;
  border: 1px solid var(--border);
  background-color: var(--surface);
}

.static-card p:last-child {
  margin-bottom: 0;
}

.static-mono {
  font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.75rem;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.static-page code {
  font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.85em;
  background-color: var(--surface-muted);
  color: var(--fg);
  padding: 0.125rem 0.35rem;
  border-radius: 0.375rem;
  border: 1px solid var(--border);
  overflow-wrap: anywhere;
}

.static-note {
  margin-top: 1rem;
  padding: 0.875rem 1rem;
  border-radius: 0.875rem;
  border: 1px solid var(--border);
  background-color: var(--surface-muted);
  font-size: 0.8125rem;
  color: var(--fg-muted);
}

.static-en {
  padding-top: 1.5rem;
  border-top: 1px solid var(--border);
}

.static-footer {
  margin-top: 2.5rem;
  padding-top: 1.5rem;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.static-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.25rem;
  font-size: 0.8125rem;
}

.static-links a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}

.static-meta {
  margin: 0;
  font-size: 0.75rem;
  color: var(--fg-muted);
}

/* Estilos para PrivacyContent reutilizado em /privacidade sem precisar de Tailwind dark:class */
.static-policy-body {
  margin-top: 1.5rem;
}

.static-policy-body > div > * + * {
  margin-top: 1.25rem;
}

.static-policy-body section > * + * {
  margin-top: 0.5rem;
}

.static-policy-body h3 {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--fg);
}

.static-policy-body p {
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.65;
  color: var(--fg-muted);
}

.static-policy-body > div > p:first-child {
  font-family: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.75rem;
}

.static-policy-body ul {
  margin: 0;
  padding-left: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  font-size: 0.8125rem;
  line-height: 1.65;
  color: var(--fg-muted);
}

.static-policy-body strong {
  color: var(--fg);
}

.static-policy-body a {
  color: var(--fg);
  text-decoration: underline;
  text-underline-offset: 2px;
}
`;

function wrapHtmlDocument(opts: {
  title: string;
  description: string;
  canonicalPath: string;
  bodyHtml: string;
}): string {
  const canonicalUrl = `https://mono-habits.web.app${opts.canonicalPath}`;
  return `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>${opts.title}</title>
    <meta name="description" content="${opts.description}" />
    <link rel="canonical" href="${canonicalUrl}" />
    <meta name="theme-color" content="#fafafa" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#09090b" media="(prefers-color-scheme: dark)" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <style>${STATIC_CSS}</style>
  </head>
  <body>
    ${opts.bodyHtml}
  </body>
</html>
`;
}

async function renderStaticPages(rootDir: string): Promise<Array<{ fileName: string; route: string; html: string }>> {
  const ssrServer = await createServer({
    root: rootDir,
    logLevel: 'error',
    server: { middlewareMode: true },
    appType: 'custom'
  });

  try {
    const [{ SobrePage }, { PrivacyPolicyStatic }] = await Promise.all([
      ssrServer.ssrLoadModule('/src/components/SobrePage.tsx'),
      ssrServer.ssrLoadModule('/src/components/PrivacyPolicy.tsx')
    ]);

    const sobreHtml = wrapHtmlDocument({
      title: 'MONO // HABITS — Sobre o aplicativo',
      description:
        'MONO // HABITS é um rastreador diário de hábitos monocromático e local-first, com integrações opcionais com Google Tarefas e Google Agenda.',
      canonicalPath: '/sobre',
      bodyHtml: renderToStaticMarkup(React.createElement(SobrePage))
    });

    const privacidadeHtml = wrapHtmlDocument({
      title: 'Política de Privacidade — MONO // HABITS',
      description:
        'Política de Privacidade do MONO // HABITS, incluindo detalhes sobre o uso limitado de dados das APIs do Google.',
      canonicalPath: '/privacidade',
      bodyHtml: renderToStaticMarkup(React.createElement(PrivacyPolicyStatic))
    });

    return [
      { fileName: 'sobre.html', route: '/sobre', html: sobreHtml },
      { fileName: 'privacidade.html', route: '/privacidade', html: privacidadeHtml }
    ];
  } finally {
    await ssrServer.close();
  }
}

function attachStaticMiddleware(
  middlewares: ViteDevServer['middlewares'] | PreviewServer['middlewares'],
  distDir: string,
  rootDir: string,
  isDev: boolean
): void {
  middlewares.use((req, res, next) => {
    const rawUrl = (req.url || '').split('?')[0];
    const normalized = rawUrl.replace(/\/+$/, '') || '/';
    const fileMap: Record<string, string> = {
      '/sobre': 'sobre.html',
      '/sobre.html': 'sobre.html',
      '/privacidade': 'privacidade.html',
      '/privacidade.html': 'privacidade.html'
    };
    const fileName = fileMap[normalized];
    if (!fileName) return next();

    if (!isDev) {
      const target = path.join(distDir, fileName);
      if (fs.existsSync(target)) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(target).pipe(res);
        return;
      }
      return next();
    }

    renderStaticPages(rootDir)
      .then((pages) => {
        const page = pages.find((p) => p.fileName === fileName);
        if (!page) return next();
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(page.html);
      })
      .catch(next);
  });
}

/**
 * Gera dist/sobre.html e dist/privacidade.html no build a partir dos componentes React,
 * sem JavaScript e sem duplicar o texto da Política de Privacidade.
 * Também serve essas rotas em `vite dev` e `vite preview`.
 */
export function staticPagesPlugin(): Plugin {
  let rootDir = process.cwd();
  let distDir = path.resolve(rootDir, 'dist');
  let isBuild = false;

  return {
    name: 'mono-habits-static-pages',
    configResolved(config) {
      rootDir = config.root;
      distDir = path.resolve(config.root, config.build.outDir);
      isBuild = config.command === 'build';
    },
    configureServer(server) {
      attachStaticMiddleware(server.middlewares, distDir, rootDir, true);
    },
    configurePreviewServer(server) {
      attachStaticMiddleware(server.middlewares, distDir, rootDir, false);
    },
    async closeBundle() {
      if (!isBuild) return;
      const pages = await renderStaticPages(rootDir);
      fs.mkdirSync(distDir, { recursive: true });
      for (const page of pages) {
        fs.writeFileSync(path.join(distDir, page.fileName), page.html, 'utf-8');
      }
    }
  };
}
