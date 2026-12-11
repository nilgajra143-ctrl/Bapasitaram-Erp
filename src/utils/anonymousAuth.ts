import { signInAnonymously, type Auth, type User } from 'firebase/auth';

const FIREBASE_PROJECT_ID = 'project-bb532c5d-caa8-4900-a11';

export function extractFirebaseAuthCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return '';
}

export function formatAnonymousAuthError(error: unknown): string {
  const code = extractFirebaseAuthCode(error);
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');

  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    return (
      `Firebase Anonymous Authentication is disabled for project ${FIREBASE_PROJECT_ID}. ` +
      'Enable Authentication -> Sign-in method -> Anonymous in Firebase Console, then tap Retry Connection.'
    );
  }

  if (code === 'auth/network-request-failed') {
    return 'Unable to reach Firebase Authentication. Check your internet connection and tap Retry Connection.';
  }

  if (code === 'auth/too-many-requests') {
    return 'Too many startup connection attempts. Please wait a moment and tap Retry Connection.';
  }

  if (code === 'auth/app-not-authorized' || code === 'auth/unauthorized-domain') {
    return (
      `This domain or Android package is not authorized in Firebase project ${FIREBASE_PROJECT_ID}. ` +
      'Check Firebase Authentication settings and tap Retry Connection.'
    );
  }

  if (code) {
    return `Unable to initialize ERP session (${code}). Please check Firebase Authentication configuration and retry.`;
  }

  if (rawMessage && rawMessage !== 'undefined') {
    return `Unable to initialize ERP session: ${rawMessage}`;
  }

  return 'Unable to initialize ERP session. Please check your connection and try again.';
}

export async function signInSilentlyAnonymously(authInstance: Auth): Promise<User> {
  const credential = await signInAnonymously(authInstance);
  return credential.user;
}
