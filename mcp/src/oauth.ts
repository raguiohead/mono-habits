import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_OAUTH_SCOPES = ['openid', 'email', 'profile'] as const;

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

export interface GoogleTokenResponse {
  access_token: string;
  id_token?: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
  scope?: string;
}

export function generatePkcePair(): PkcePair {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function generateState(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function buildAuthorizationUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  authEndpoint?: string;
}): string {
  const url = new URL(params.authEndpoint || GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_OAUTH_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export async function exchangeCodeForTokens(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  clientSecret?: string;
  tokenEndpoint?: string;
  fetchFn?: typeof fetch;
}): Promise<GoogleTokenResponse> {
  const fetchFn = params.fetchFn ?? fetch;
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
    client_id: params.clientId
  });
  if (params.clientSecret) {
    body.set('client_secret', params.clientSecret);
  }

  const res = await fetchFn(params.tokenEndpoint || GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let errMsg = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(errText) as { error?: string; error_description?: string };
      errMsg = parsed.error_description || parsed.error || errMsg;
    } catch {
      if (errText) errMsg = errText.slice(0, 200);
    }
    throw new Error(`Falha ao trocar o código OAuth por tokens: ${errMsg}`);
  }

  return (await res.json()) as GoogleTokenResponse;
}

export async function refreshGoogleTokens(params: {
  refreshToken: string;
  clientId: string;
  clientSecret?: string;
  tokenEndpoint?: string;
  fetchFn?: typeof fetch;
}): Promise<GoogleTokenResponse> {
  const fetchFn = params.fetchFn ?? fetch;
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: params.refreshToken,
    client_id: params.clientId
  });
  if (params.clientSecret) {
    body.set('client_secret', params.clientSecret);
  }

  const res = await fetchFn(params.tokenEndpoint || GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let errMsg = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(errText) as { error?: string; error_description?: string };
      errMsg = parsed.error_description || parsed.error || errMsg;
    } catch {
      if (errText) errMsg = errText.slice(0, 200);
    }
    throw new Error(
      `Sessão Google expirada ou revogada (${errMsg}). Rode "mono-habits-mcp login" novamente.`
    );
  }

  return (await res.json()) as GoogleTokenResponse;
}

export function openBrowser(url: string): boolean {
  try {
    if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
      return true;
    }
    if (process.platform === 'win32') {
      const child = spawn('rundll32', ['url.dll,FileProtocolHandler', url], {
        detached: true,
        stdio: 'ignore'
      });
      child.unref();
      return true;
    }
    const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export interface LoopbackLoginOptions {
  clientId: string;
  clientSecret?: string;
  authEndpoint?: string;
  tokenEndpoint?: string;
  openBrowserFn?: (url: string) => boolean;
  onAuthUrl?: (url: string) => void;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

/**
 * Executa o fluxo OAuth 2.0 loopback para aplicativo de computador com PKCE (S256).
 * Nunca loga tokens.
 */
export async function runLoopbackOAuthLogin(options: LoopbackLoginOptions): Promise<GoogleTokenResponse> {
  const { codeVerifier, codeChallenge } = generatePkcePair();
  const expectedState = generateState();
  const timeoutMs = options.timeoutMs ?? 180_000;

  let resolveCode!: (code: string) => void;
  let rejectCode!: (err: Error) => void;
  const codePromise = new Promise<string>((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname !== '/callback') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Não encontrado.');
      return;
    }

    const error = reqUrl.searchParams.get('error');
    const code = reqUrl.searchParams.get('code');
    const state = reqUrl.searchParams.get('state');

    if (error) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><body><h2>Login cancelado</h2><p>Você pode fechar esta aba e voltar ao terminal.</p></body></html>');
      rejectCode(new Error(`Login Google cancelado ou negado: ${error}`));
      return;
    }

    if (!state || state !== expectedState) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><body><h2>Estado OAuth inválido</h2><p>Tente rodar o login novamente.</p></body></html>');
      rejectCode(new Error('Falha de validação CSRF (state OAuth inválido).'));
      return;
    }

    if (!code) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><body><h2>Código ausente</h2><p>Tente rodar o login novamente.</p></body></html>');
      rejectCode(new Error('Google não retornou o código de autorização.'));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      '<html><body style="font-family:sans-serif;max-width:480px;margin:48px auto;text-align:center;">' +
        '<h2>MONO // HABITS conectado</h2>' +
        '<p>Você pode fechar esta aba e voltar ao terminal.</p>' +
        '</body></html>'
    );
    resolveCode(code);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  const redirectUri = `http://127.0.0.1:${address.port}/callback`;
  const authUrl = buildAuthorizationUrl({
    clientId: options.clientId,
    redirectUri,
    state: expectedState,
    codeChallenge,
    authEndpoint: options.authEndpoint
  });

  const timer = setTimeout(() => {
    rejectCode(new Error('Tempo esgotado aguardando o login no navegador. Tente novamente.'));
  }, timeoutMs);

  try {
    options.onAuthUrl?.(authUrl);
    const opener = options.openBrowserFn ?? openBrowser;
    opener(authUrl);
    const code = await codePromise;
    const tokens = await exchangeCodeForTokens({
      code,
      codeVerifier,
      redirectUri,
      clientId: options.clientId,
      clientSecret: options.clientSecret,
      tokenEndpoint: options.tokenEndpoint,
      fetchFn: options.fetchFn
    });
    return tokens;
  } finally {
    clearTimeout(timer);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
