import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  setPersistence,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

function canUseStorage(kind: 'localStorage' | 'sessionStorage'): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const store = window[kind];
    const probeKey = '__kd_auth_probe__';
    store.setItem(probeKey, '1');
    store.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

// Avoid IndexedDB DB_TIMEOUT (auth/internal-error) introduced in @firebase/auth >= 1.13.12
// by preferring fast synchronous localStorage persistence with session/memory fallbacks.
function initResilientAuth(): Auth {
  const hasLocal = canUseStorage('localStorage');
  const hasSession = canUseStorage('sessionStorage');
  const persistence = [
    ...(hasLocal ? [browserLocalPersistence] : []),
    ...(hasSession ? [browserSessionPersistence] : []),
    inMemoryPersistence,
  ];
  const preferred = hasLocal
    ? browserLocalPersistence
    : hasSession
      ? browserSessionPersistence
      : inMemoryPersistence;

  try {
    return initializeAuth(app, {
      persistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    const existing = getAuth(app);
    void setPersistence(existing, preferred).catch(() => undefined);
    return existing;
  }
}

export const auth = initResilientAuth();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const msg = error instanceof Error ? error.message : String(error || '');

  if (msg.includes('DB_TIMEOUT')) {
    return 'Le navigateur a mis trop de temps à enregistrer la session. Veuillez actualiser la page ou réessayer la connexion.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'La fenêtre de connexion Google a été fermée avant la fin. Cliquez à nouveau pour réessayer.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Votre navigateur a bloqué la fenêtre Google. Autorisez les fenêtres pop-up pour ce site puis réessayez.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Connexion réseau interrompue. Vérifiez votre accès Internet et réessayez.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Ce domaine n’est pas encore autorisé dans la configuration Firebase Authentication.';
  }
  if (code === 'auth/internal-error') {
    return 'Erreur interne d’authentification. Veuillez réessayer dans quelques instants.';
  }
  return msg || 'Impossible de finaliser la connexion Google. Veuillez réessayer.';
}

export async function signInWithGooglePopup(): Promise<{ user: User }> {
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error || '');
    if (msg.includes('DB_TIMEOUT')) {
      // Often authentication succeeded server-side right before the local DB write timed out.
      await new Promise((resolve) => window.setTimeout(resolve, 180));
      if (auth.currentUser) {
        return { user: auth.currentUser };
      }
      try {
        await setPersistence(auth, browserLocalPersistence);
      } catch {
        await setPersistence(auth, inMemoryPersistence).catch(() => undefined);
      }
      return await signInWithPopup(auth, googleProvider);
    }
    throw error;
  }
}

export const signOutUser = () => signOut(auth);
