import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  connectAuthEmulator,
  inMemoryPersistence,
  initializeAuth,
  signInWithCredential,
  type Auth,
  type User
} from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { FIREBASE_CONFIG, getOAuthClientConfig } from './config.js';
import { loadCredentials } from './credentials.js';
import { refreshGoogleTokens } from './oauth.js';

export interface FirebaseSessionHandles {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

let cachedHandles: FirebaseSessionHandles | null = null;
let cachedExpiryMs = 0;

function parseHostPort(raw: string): { host: string; port: number } {
  const cleaned = raw.replace(/^https?:\/\//, '');
  const idx = cleaned.lastIndexOf(':');
  if (idx === -1) return { host: cleaned, port: 80 };
  return { host: cleaned.slice(0, idx), port: Number(cleaned.slice(idx + 1)) };
}

export function getFirebaseHandles(appName = 'mono-habits-mcp'): FirebaseSessionHandles {
  if (cachedHandles) return cachedHandles;

  const existing = getApps().find((a) => a.name === appName);
  const app = existing ?? initializeApp(FIREBASE_CONFIG, appName);
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  const db = getFirestore(app);

  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    const authUrl = process.env.FIREBASE_AUTH_EMULATOR_HOST.startsWith('http')
      ? process.env.FIREBASE_AUTH_EMULATOR_HOST
      : `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
    connectAuthEmulator(auth, authUrl, { disableWarnings: true });
  }
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const { host, port } = parseHostPort(process.env.FIRESTORE_EMULATOR_HOST);
    connectFirestoreEmulator(db, host, port);
  }

  cachedHandles = { app, auth, db };
  return cachedHandles;
}

export async function signInFirebaseWithGoogleIdToken(auth: Auth, idToken: string): Promise<User> {
  const credential = GoogleAuthProvider.credential(idToken);
  const result = await signInWithCredential(auth, credential);
  return result.user;
}

export interface AuthenticatedContext {
  auth: Auth;
  db: Firestore;
  uid: string;
  email?: string;
}

/**
 * Garante sessão autenticada no Firebase Auth usando o refresh token salvo em disco.
 * Renova automaticamente quando o token está ausente ou perto de expirar.
 */
export async function ensureAuthenticated(options?: {
  credentialsPath?: string;
  tokenEndpoint?: string;
  fetchFn?: typeof fetch;
}): Promise<AuthenticatedContext> {
  const handles = getFirebaseHandles();
  const now = Date.now();

  if (handles.auth.currentUser && now < cachedExpiryMs - 60_000) {
    return {
      auth: handles.auth,
      db: handles.db,
      uid: handles.auth.currentUser.uid,
      email: handles.auth.currentUser.email ?? undefined
    };
  }

  const creds = loadCredentials(options?.credentialsPath);
  if (!creds) {
    throw new Error(
      'Nenhuma conta conectada. Execute "mono-habits-mcp login" no terminal para entrar com sua conta Google.'
    );
  }

  const oauthConfig = getOAuthClientConfig();
  const tokens = await refreshGoogleTokens({
    refreshToken: creds.refreshToken,
    clientId: oauthConfig.clientId,
    clientSecret: oauthConfig.clientSecret,
    tokenEndpoint: options?.tokenEndpoint,
    fetchFn: options?.fetchFn
  });

  if (!tokens.id_token) {
    throw new Error(
      'Google não retornou id_token ao renovar a sessão. Rode "mono-habits-mcp login" novamente.'
    );
  }

  const user = await signInFirebaseWithGoogleIdToken(handles.auth, tokens.id_token);
  const expiresInSec = typeof tokens.expires_in === 'number' && tokens.expires_in > 0 ? tokens.expires_in : 3600;
  cachedExpiryMs = now + expiresInSec * 1000;

  return {
    auth: handles.auth,
    db: handles.db,
    uid: user.uid,
    email: user.email ?? undefined
  };
}
