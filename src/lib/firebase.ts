import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  reauthenticateWithCredential,
  signOut,
  onAuthStateChanged,
  deleteUser,
  reauthenticateWithPopup,
  type Auth,
  type AuthCredential,
  type User
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  clearIndexedDbPersistence,
  collection,
  doc,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  getDocs,
  type DocumentReference,
  type Firestore
} from 'firebase/firestore';
import { type PomoSession } from '@/types/habit';
import { chunkItems, sanitizeSessionForCloud } from './pomo';
import { clearLocalUserData } from './storage';
import { firebaseConfig } from './firebaseConfig';

const env = import.meta.env;

export const appId = env.VITE_APP_ID || 'mono-habit-tracker';

/** Subcoleções usadas pelo app sob `/artifacts/{appId}/users/{uid}` */
export const USER_COLLECTIONS = ['habits', 'logs', 'progress', 'graces', 'slips', 'pomoSessions', 'tasks', 'goals', 'prefs'] as const;

/** Bancos IndexedDB do Firebase Auth/SDK e da fila do Service Worker a apagar na limpeza do aparelho */
export const APP_INDEXED_DB_NAMES = [
  'firebaseLocalStorageDb',
  'firebase-heartbeat-database',
  'firebase-installations-database',
  'firebase-messaging-database',
  'mono-habits-sw'
] as const;


export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.projectId &&
  firebaseConfig.appId
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

/**
 * Inicializa o Firestore com cache persistente em IndexedDB e suporte a múltiplas abas (tabManager).
 * Garante que escritas e check-ins feitos offline sobrevivam a fechamentos e recarregamentos da página.
 * Recorre com segurança a getFirestore(app) caso já tenha sido inicializado ou o ambiente não suporte IndexedDB.
 */
export function createFirestoreDb(firebaseApp: FirebaseApp): Firestore {
  try {
    return initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
  } catch {
    return getFirestore(firebaseApp);
  }
}

if (isFirebaseConfigured) {
  try {
    app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
    // No nativo, getAuth carregaria o resolver de popup/redirect, que trava na WebView
    auth = Capacitor.isNativePlatform()
      ? initializeAuth(app, { persistence: indexedDBLocalPersistence })
      : getAuth(app);
    db = createFirestoreDb(app);
  } catch (error) {
    console.warn('[Firebase] Falha na inicialização:', error);
  }
}

/** App do Firebase já inicializado (ou null), para Analytics e Cloud Messaging */
export const getFirebaseApp = (): FirebaseApp | null => app;

const BATCH_CHUNK_SIZE = 450;

/**
 * Remove em lote (writeBatch) todos os documentos do usuário no Firestore
 * (hábitos, check-ins, dias de graça, escorregões, sessões Pomo e documento raiz do usuário).
 */
export async function deleteAllCloudData(uid: string): Promise<void> {
  if (!db) return;
  const activeDb = db;
  const snaps = await Promise.all(
    USER_COLLECTIONS.map((name) => getDocs(collection(activeDb, 'artifacts', appId, 'users', uid, name)))
  );
  const refs: DocumentReference[] = [];
  for (const snap of snaps) {
    for (const d of snap.docs) {
      refs.push(d.ref);
    }
  }
  refs.push(doc(activeDb, 'artifacts', appId, 'users', uid));

  for (const chunk of chunkItems(refs, BATCH_CHUNK_SIZE)) {
    const batch = writeBatch(activeDb);
    for (const ref of chunk) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

/**
 * Remove sessões específicas do Pomo no Firestore em lotes (writeBatch, <= 450 por lote).
 */
export async function deletePomoSessionsCloud(uid: string, sessionIds: string[]): Promise<void> {
  if (!db || sessionIds.length === 0) return;
  const activeDb = db;
  for (const chunk of chunkItems(sessionIds, BATCH_CHUNK_SIZE)) {
    const batch = writeBatch(activeDb);
    for (const id of chunk) {
      batch.delete(doc(activeDb, 'artifacts', appId, 'users', uid, 'pomoSessions', id));
    }
    await batch.commit();
  }
}

/**
 * Restaura sessões específicas do Pomo no Firestore em lotes (writeBatch, <= 450 por lote).
 */
export async function restorePomoSessionsCloud(uid: string, sessions: PomoSession[]): Promise<void> {
  if (!db || sessions.length === 0) return;
  const activeDb = db;
  for (const chunk of chunkItems(sessions, BATCH_CHUNK_SIZE)) {
    const batch = writeBatch(activeDb);
    for (const session of chunk) {
      const clean = sanitizeSessionForCloud(session);
      batch.set(doc(activeDb, 'artifacts', appId, 'users', uid, 'pomoSessions', clean.id), clean);
    }
    await batch.commit();
  }
}

/** Login Google nativo (plugin Capacitor) → credencial do Firebase JS SDK. Lança se o usuário cancelar. */
export async function getNativeGoogleCredential(): Promise<AuthCredential> {
  const result = await FirebaseAuthentication.signInWithGoogle();
  const idToken = result.credential?.idToken;
  if (!idToken) throw new Error('Google não retornou idToken.');
  return GoogleAuthProvider.credential(idToken, result.credential?.accessToken);
}

export const NO_GOOGLE_ACCOUNTS_MESSAGE =
  'Nenhuma conta Google neste aparelho. Adicione uma conta nas configurações do Android e tente de novo.';

/** Detecta ausência de conta Google no aparelho (Credential Manager 28433 / No credentials available) */
export function isNoCredentialsError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'string') {
    return /no credentials? available|28433|getcredentialnocredentialsexception|no matching credential/i.test(error);
  }
  const e = error as { code?: string | number; message?: string; errorMessage?: string; name?: string } | null;
  const combined = `${e?.name ?? ''} ${e?.code ?? ''} ${e?.message ?? ''} ${e?.errorMessage ?? ''} ${String(error)}`;
  return /no credentials? available|28433|getcredentialnocredentialsexception|no matching credential/i.test(combined);
}

/** Detecta cancelamento do seletor de contas nativo (as mensagens variam entre versões do Android) */
export function isNativeSignInCanceled(error: unknown): boolean {
  if (!error) return false;
  if (isNoCredentialsError(error)) return false;
  if (typeof error === 'string') {
    return /cancel|closed[-_ ]by[-_ ]user|popup[-_ ]closed|user[-_ ]cancel/i.test(error);
  }
  const e = error as { code?: string | number; message?: string; errorMessage?: string; name?: string } | null;
  const combined = `${e?.name ?? ''} ${e?.code ?? ''} ${e?.message ?? ''} ${e?.errorMessage ?? ''} ${String(error)}`;
  return /cancel|closed[-_ ]by[-_ ]user|popup[-_ ]closed|user[-_ ]cancel/i.test(combined);
}

/** Encerra a sessão nativa do plugin (ignora erro) */
export async function nativeSignOut(): Promise<void> {
  try {
    await FirebaseAuthentication.signOut();
  } catch {
    // sem sessão nativa: nada a fazer
  }
}

function deleteSingleIndexedDb(idb: IDBFactory, name: string, timeoutMs = 400): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    try {
      const req = idb.deleteDatabase(name);
      const done = () => {
        clearTimeout(timer);
        finish();
      };
      req.onsuccess = done;
      req.onerror = done;
      req.onblocked = done;
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

/** Apaga os bancos IndexedDB do Firebase Auth, Firestore e do app para não restaurar a sessão após reload */
export async function deleteAppIndexedDatabases(
  idb: IDBFactory | null | undefined = typeof indexedDB !== 'undefined' ? indexedDB : null
): Promise<void> {
  if (!idb) return;
  const names = new Set<string>(APP_INDEXED_DB_NAMES);
  if (typeof idb.databases === 'function') {
    try {
      const dbs = await idb.databases();
      for (const info of dbs) {
        if (
          info?.name &&
          (/^firebase/i.test(info.name) || /^mono-habits/i.test(info.name) || /^firestore\//i.test(info.name))
        ) {
          names.add(info.name);
        }
      }
    } catch {
      /* alguns navegadores não expõem indexedDB.databases() */
    }
  }
  await Promise.all(Array.from(names).map((name) => deleteSingleIndexedDb(idb, name)));
}

/**
 * Encerra a sessão Firebase (web e nativa), finaliza o Firestore e limpa seu cache persistente,
 * apaga os bancos IndexedDB da sessão/fila, limpa o localStorage do usuário (incluindo o PIN)
 * e só então recarrega a página.
 */
export async function wipeDeviceDataAndReload(opts?: {
  reload?: () => void;
  signOutFn?: () => Promise<void>;
  nativeSignOutFn?: () => Promise<void>;
  isNative?: boolean;
  idb?: IDBFactory | null;
  firestoreDb?: Firestore | null;
  terminateFirestoreFn?: (db: Firestore) => Promise<void>;
  clearFirestorePersistenceFn?: (db: Firestore) => Promise<void>;
}): Promise<void> {
  const isNative = opts?.isNative ?? Capacitor.isNativePlatform();
  const runNativeSignOut = opts?.nativeSignOutFn ?? nativeSignOut;
  const runSignOut =
    opts?.signOutFn ??
    (async () => {
      if (auth) await signOut(auth);
    });
  const reload = opts?.reload ?? (() => window.location.reload());
  const activeDb = opts?.firestoreDb !== undefined ? opts.firestoreDb : db;
  const runTerminate = opts?.terminateFirestoreFn ?? terminate;
  const runClearPersistence = opts?.clearFirestorePersistenceFn ?? clearIndexedDbPersistence;

  if (isNative) {
    try {
      await runNativeSignOut();
    } catch {
      /* ignora erro do plugin nativo */
    }
  }
  try {
    await runSignOut();
  } catch {
    /* ignora falha ao deslogar */
  }

  if (activeDb) {
    try {
      await runTerminate(activeDb);
    } catch {
      /* ignora falha ao finalizar Firestore */
    }
    try {
      await runClearPersistence(activeDb);
    } catch {
      /* ignora falha ao limpar persistência do Firestore */
    }
  }

  await deleteAppIndexedDatabases(opts?.idb);
  clearLocalUserData();
  reload();
}

export {
  app,
  auth,
  db,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  reauthenticateWithCredential,
  signOut,
  onAuthStateChanged,
  deleteUser,
  reauthenticateWithPopup,
  collection,
  doc,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  getDocs,
  type User
};
