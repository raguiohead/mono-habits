import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getOAuthClientConfig } from '../src/config.js';
import { deleteCredentials, loadCredentials, saveCredentials } from '../src/credentials.js';
import { resolveDateKey, resolveNow } from '../src/dates.js';
import {
  buildAuthorizationUrl,
  generatePkcePair,
  refreshGoogleTokens,
  runLoopbackOAuthLogin
} from '../src/oauth.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-habits-mcp-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('config e credenciais', () => {
  it('usa o cliente OAuth padrão do projeto e aceita sobrescrita por variável de ambiente', () => {
    expect(getOAuthClientConfig({} as NodeJS.ProcessEnv).clientId).toMatch(
      /^423856759350-[a-z0-9]+\.apps\.googleusercontent\.com$/
    );
    expect(
      getOAuthClientConfig({
        MONO_HABITS_OAUTH_CLIENT_ID: 'outro-id',
        MONO_HABITS_OAUTH_CLIENT_SECRET: 'outro-secret'
      } as NodeJS.ProcessEnv)
    ).toEqual({ clientId: 'outro-id', clientSecret: 'outro-secret' });
  });

  it('salva, lê e remove credenciais com permissão 0600', () => {
    const dir = makeTempDir();
    const credsPath = path.join(dir, 'credentials.json');

    saveCredentials(
      { refreshToken: 'rt-secret-test', email: 'user@example.com', uid: 'u1', updatedAt: 12345 },
      credsPath
    );

    const loaded = loadCredentials(credsPath);
    expect(loaded).toEqual({
      refreshToken: 'rt-secret-test',
      email: 'user@example.com',
      uid: 'u1',
      updatedAt: 12345
    });

    if (process.platform !== 'win32') {
      const mode = fs.statSync(credsPath).mode & 0o777;
      expect(mode).toBe(0o600);
    }

    expect(deleteCredentials(credsPath)).toBe(true);
    expect(loadCredentials(credsPath)).toBeNull();
    expect(deleteCredentials(credsPath)).toBe(false);
  });
});

describe('OAuth 2.0 loopback PKCE', () => {
  it('gera PKCE S256 e URL de autorização com escopos mínimos', () => {
    const { codeVerifier, codeChallenge } = generatePkcePair();
    expect(codeVerifier.length).toBeGreaterThanOrEqual(40);
    expect(codeChallenge).not.toBe(codeVerifier);

    const url = new URL(
      buildAuthorizationUrl({
        clientId: 'client-123.apps.googleusercontent.com',
        redirectUri: 'http://127.0.0.1:4000/callback',
        state: 'st-abc',
        codeChallenge
      })
    );

    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe('st-abc');
  });

  it('completa o fluxo loopback contra um servidor de tokens falso', async () => {
    let receivedBody = '';
    const tokenServer = http.createServer((req, res) => {
      req.on('data', (chunk) => {
        receivedBody += chunk.toString();
      });
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: 'fake-access',
            id_token: 'fake-id-token',
            refresh_token: 'fake-refresh-token',
            expires_in: 3600,
            token_type: 'Bearer'
          })
        );
      });
    });

    await new Promise<void>((resolve) => tokenServer.listen(0, '127.0.0.1', () => resolve()));
    const tokenPort = (tokenServer.address() as AddressInfo).port;

    try {
      const tokens = await runLoopbackOAuthLogin({
        clientId: 'fake-client-id',
        clientSecret: 'fake-secret',
        tokenEndpoint: `http://127.0.0.1:${tokenPort}/token`,
        openBrowserFn(authUrl) {
          const parsed = new URL(authUrl);
          const redirectUri = parsed.searchParams.get('redirect_uri')!;
          const state = parsed.searchParams.get('state')!;
          // Simula callback do Google no navegador
          void fetch(`${redirectUri}?code=fake-auth-code&state=${encodeURIComponent(state)}`);
          return true;
        }
      });

      expect(tokens.refresh_token).toBe('fake-refresh-token');
      expect(tokens.id_token).toBe('fake-id-token');
      const form = new URLSearchParams(receivedBody);
      expect(form.get('grant_type')).toBe('authorization_code');
      expect(form.get('code')).toBe('fake-auth-code');
      expect(form.get('code_verifier')).toBeTruthy();
      expect(form.get('client_secret')).toBe('fake-secret');
    } finally {
      await new Promise<void>((resolve) => tokenServer.close(() => resolve()));
    }
  });

  it('refreshGoogleTokens falha com mensagem clara mandando rodar login', async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been revoked.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });

    await expect(
      refreshGoogleTokens({
        refreshToken: 'expired-token',
        clientId: 'cid',
        fetchFn: fakeFetch
      })
    ).rejects.toThrow(/mono-habits-mcp login/);
  });
});

describe('datas locais e fuso horário', () => {
  it('resolve data correta em America/Sao_Paulo sem assumir UTC', () => {
    // 2026-12-21 01:30 UTC ainda é 2026-12-20 22:30 em America/Sao_Paulo (-03:00)
    const instant = new Date('2026-12-21T01:30:00.000Z');
    const sp = resolveNow({ timeZone: 'America/Sao_Paulo' }, instant);
    expect(sp.getFullYear()).toBe(2026);
    expect(sp.getMonth()).toBe(11);
    expect(sp.getDate()).toBe(20);
    expect(sp.getHours()).toBe(22);
    expect(resolveDateKey(undefined, { timeZone: 'America/Sao_Paulo' }, instant)).toBe('2026-12-20');
  });

  it('rejeita fuso horário ou data inválidos', () => {
    expect(() => resolveNow({ timeZone: 'Invalid/Zone' })).toThrow(/Fuso horário inválido/);
    expect(() => resolveDateKey('2026-02-31')).toThrow(/Data inválida/);
  });
});
