import os from 'node:os';
import path from 'node:path';

/**
 * Configuração pública do Firebase. A `apiKey` é exclusiva do MCP (a do site só aceita referenciadores HTTP)
 * e está limitada às APIs Identity Toolkit, Token Service e Cloud Firestore.
 * O acesso aos dados continua 100% protegido pelas regras do Firestore e pelo login Google do usuário.
 */
export const FIREBASE_CONFIG = {
  apiKey: process.env.MONO_HABITS_FIREBASE_API_KEY || 'AIzaSyAXgweRDTgRW_0KR0tEJWwAPRuhquHYnbY',
  authDomain: process.env.MONO_HABITS_FIREBASE_AUTH_DOMAIN || 'mono-habits.firebaseapp.com',
  projectId: process.env.MONO_HABITS_FIREBASE_PROJECT_ID || 'mono-habits',
  storageBucket: process.env.MONO_HABITS_FIREBASE_STORAGE_BUCKET || 'mono-habits.firebasestorage.app',
  messagingSenderId: process.env.MONO_HABITS_FIREBASE_MESSAGING_SENDER_ID || '423856759350',
  appId: process.env.MONO_HABITS_FIREBASE_APP_ID || '1:423856759350:web:476fde2f03cfbbcb906e97',
  measurementId: process.env.MONO_HABITS_FIREBASE_MEASUREMENT_ID || 'G-80Y4TC0MDL'
} as const;

export const APP_ID = process.env.MONO_HABITS_APP_ID || 'mono-habit-tracker';

export const USER_COLLECTIONS = [
  'habits',
  'logs',
  'progress',
  'graces',
  'slips',
  'pomoSessions',
  'tasks',
  'goals',
  'prefs'
] as const;

/**
 * Client ID/secret padrão do cliente OAuth "Aplicativo para computador" do projeto Google Cloud 423856759350.
 * Podem ser sobrescritos pelas variáveis `MONO_HABITS_OAUTH_CLIENT_ID` e `MONO_HABITS_OAUTH_CLIENT_SECRET`.
 * Enquanto não forem preenchidos, o comando `login` falha com uma mensagem clara.
 */
export const DEFAULT_OAUTH_CLIENT_ID = '423856759350-ce47bdtj77ptdnje0gj7sj2ah11thjsr.apps.googleusercontent.com';
export const DEFAULT_OAUTH_CLIENT_SECRET = '';

export interface OAuthClientConfig {
  clientId: string;
  clientSecret?: string;
}

export function getOAuthClientConfig(env: NodeJS.ProcessEnv = process.env): OAuthClientConfig {
  const clientId = (env.MONO_HABITS_OAUTH_CLIENT_ID || DEFAULT_OAUTH_CLIENT_ID).trim();
  const clientSecret = (env.MONO_HABITS_OAUTH_CLIENT_SECRET || DEFAULT_OAUTH_CLIENT_SECRET).trim();

  if (!clientId) {
    throw new Error(
      'Cliente OAuth não configurado. Defina a variável de ambiente MONO_HABITS_OAUTH_CLIENT_ID ' +
        '(e, se aplicável, MONO_HABITS_OAUTH_CLIENT_SECRET) com as credenciais do cliente OAuth ' +
        '"Aplicativo para computador" do projeto Google Cloud 423856759350. ' +
        'Consulte mcp/README.md para o passo a passo.'
    );
  }

  return clientSecret ? { clientId, clientSecret } : { clientId };
}

/**
 * Diretório de configuração do usuário (Linux/XDG, macOS, Windows) sem dependências nativas.
 */
export function getConfigDir(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir()
): string {
  if (env.MONO_HABITS_MCP_CONFIG_DIR?.trim()) {
    return path.resolve(env.MONO_HABITS_MCP_CONFIG_DIR.trim());
  }
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    return path.join(appData, 'mono-habits-mcp');
  }
  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'mono-habits-mcp');
  }
  const xdg = env.XDG_CONFIG_HOME || path.join(homeDir, '.config');
  return path.join(xdg, 'mono-habits-mcp');
}

export function getCredentialsPath(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir()
): string {
  return path.join(getConfigDir(platform, env, homeDir), 'credentials.json');
}

export function shouldShowHidden(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (argv.includes('--show-hidden')) return true;
  const flag = (env.MONO_HABITS_MCP_SHOW_HIDDEN || '').trim().toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'yes';
}
