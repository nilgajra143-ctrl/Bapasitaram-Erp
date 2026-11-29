import { SocialLogin } from '@capgo/capacitor-social-login';
import { GOOGLE_WEB_CLIENT_ID } from '../firebase';
import { isCapacitorNative } from './capacitorPlatform';

let googleSignInInitialized = false;

export interface NativeGoogleSignInResult {
  idToken: string;
  email: string | null;
}

/**
 * Initializes native Android Google Sign-In (Credential Manager) using the
 * existing Firebase project's Web OAuth Client ID (`firebase-applet-config.json`).
 * Sets `skipAuthOnlyAuthorizationAfterSignIn: true` for full compatibility with
 * stock Capacitor `BridgeActivity` on Vivo Android devices.
 */
async function ensureNativeGoogleInitialized(): Promise<void> {
  if (googleSignInInitialized) return;
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw new Error(
      'Missing Web OAuth Client ID (oAuthClientId) in firebase-applet-config.json.'
    );
  }
  await SocialLogin.initialize({
    google: {
      webClientId: GOOGLE_WEB_CLIENT_ID,
      mode: 'online',
      skipAuthOnlyAuthorizationAfterSignIn: true,
    },
  });
  googleSignInInitialized = true;
}

/**
 * Runs native Android Google Sign-In and returns the Google OIDC `idToken`
 * so Firebase Auth can complete sign-in via `GoogleAuthProvider.credential(idToken)`.
 */
export async function signInWithNativeGoogle(): Promise<NativeGoogleSignInResult> {
  if (!isCapacitorNative()) {
    throw new Error('Native Google Sign-In is only available inside the Capacitor mobile app.');
  }

  await ensureNativeGoogleInitialized();

  // Omit `scopes` intentionally: @capgo/capacitor-social-login automatically
  // includes openid, userinfo.email, and userinfo.profile by default. Passing
  // any `scopes` array triggers custom-scope OAuth authorization and fails on
  // stock BridgeActivity ("You CANNOT use scopes without modifying the main activity").
  const response = await SocialLogin.login({
    provider: 'google',
    options: {
      style: 'standard',
      filterByAuthorizedAccounts: false,
      autoSelectEnabled: false,
    },
  });

  if (response.provider !== 'google') {
    throw new Error('Unexpected authentication provider returned by Android.');
  }

  const result = response.result;
  if (result.responseType !== 'online' || !result.idToken) {
    throw new Error(
      'Google Sign-In did not return an ID token. Verify that Web OAuth Client ID and SHA-1 match the existing Firebase project.'
    );
  }

  return {
    idToken: result.idToken,
    email: result.profile?.email ?? null,
  };
}

/**
 * Clears cached native Google session on Sign Out so operators on shared
 * Android phones can choose a different Google account cleanly.
 */
export async function signOutNativeGoogle(): Promise<void> {
  if (!isCapacitorNative()) return;
  try {
    await ensureNativeGoogleInitialized();
    await SocialLogin.logout({ provider: 'google' });
  } catch {
    // Non-blocking: Firebase Auth signOut already clears the ERP session
  }
}

/**
 * Maps native Android Credential Manager / Firebase Auth errors to clear,
 * actionable messages while preserving the exact error code for verification.
 */
export function formatAndroidGoogleSignInError(err: unknown): string {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : 'Unable to complete Android Google Sign-In.';
  const code = (err as { code?: string })?.code || '';
  const combined = `${code} ${rawMessage}`.toLowerCase();

  if (combined.includes('reauth failed') || combined.includes('[16]')) {
    return `Android Google Sign-In failed ([16] Account reauth failed). Check: (1) this exact installed APK's SHA-1 is registered for com.bapasitaram.transporterp in Firebase project project-bb532c5d-caa8-4900-a11; (2) Google Cloud OAuth Consent Screen is External and your Gmail is added under Test users if in Testing mode; (3) Google Play Services and Google Account sign-in are active on this device.`;
  }

  if (
    combined.includes('cancel') ||
    combined.includes('popup-closed-by-user') ||
    combined.includes('16:') ||
    combined.includes('user canceled')
  ) {
    return 'Google Sign-In was cancelled before selecting an account.';
  }

  if (combined.includes('network') || combined.includes('auth/network-request-failed')) {
    return 'Network connection interrupted. Please check internet access on your phone and retry.';
  }

  if (
    combined.includes('developer_error') ||
    combined.includes('10:') ||
    combined.includes('28444') ||
    combined.includes('28404') ||
    combined.includes('credential manager rejected') ||
    combined.includes('no credentials available')
  ) {
    return `Android Google Sign-In configuration mismatch (${code || rawMessage}). Verify SHA-1/SHA-256 for com.bapasitaram.transporterp and google-services.json in Firebase project project-bb532c5d-caa8-4900-a11.`;
  }

  if (code) {
    return `Android Google Sign-In failed (${code}): ${rawMessage}`;
  }

  return `Android Google Sign-In failed: ${rawMessage}`;
}
