import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const ADMIN_EMAIL = 'capitalone.offcl@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const AUTHORIZED_VERCEL_DOMAINS = [
  'dispatch-automation.vercel.app',
  'kesslerandreed-ht92taf3l-tailong1.vercel.app',
] as const;

export interface AuthUiError {
  code: string;
  message: string;
  unauthorizedHost?: string;
}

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
  path: string | null,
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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}

export function formatFirebaseAuthError(error: unknown): AuthUiError | null {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return null;
  }

  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      unauthorizedHost: host,
      message: `Domain "${host}" is not authorized in Firebase Authentication yet. Add "${host}" under Firebase Console → Project "${FIREBASE_PROJECT_ID}" → Authentication → Settings → Authorized domains.`,
    };
  }

  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      message: `Google Sign-In is disabled in Firebase Project "${FIREBASE_PROJECT_ID}". Enable Google under Authentication → Sign-in method.`,
    };
  }

  if (code === 'auth/popup-blocked') {
    return {
      code,
      message:
        'Your browser blocked the Google Sign-In popup. Please allow popups for this site and click Sign In again.',
    };
  }

  const rawMsg = error instanceof Error ? error.message : 'Google Sign-In failed. Please try again.';
  return {
    code: code || 'auth/unknown',
    message: rawMsg,
  };
}

export async function resolvePendingRedirectAuth(): Promise<UserCredential | null> {
  return getRedirectResult(auth);
}

export async function signInWithGoogle() {
  googleProvider.setCustomParameters({ prompt: 'select_account' });
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    const isStandaloneWindow = typeof window !== 'undefined' && window.self === window.top;

    // Outside iframes (e.g., Vercel standalone browser), fall back to redirect if popup was blocked
    if (
      isStandaloneWindow &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw error;
  }
}

export async function signOutUser() {
  return firebaseSignOut(auth);
}

testConnection();
