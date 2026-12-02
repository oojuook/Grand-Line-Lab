export interface AuthIdentity {
  uid: string;
  emailVerified: boolean;
  providerData: ReadonlyArray<{providerId: string}>;
}

// UI indication only. Any future privileged server operation must independently
// verify a Firebase ID token and enforce the same claim; email is never authority.
export function isMaster(user: AuthIdentity | null, claims: Record<string, unknown>): boolean {
  const firebase = claims.firebase as {sign_in_provider?: unknown} | undefined;
  return !!user && user.emailVerified && claims.email_verified === true
    && user.providerData.some(provider => provider.providerId === 'google.com')
    && firebase?.sign_in_provider === 'google.com' && claims.master === true;
}

export const SETUP_REQUIRED = 'Google login needs setup: configure VITE_FIREBASE_API_KEY in the build environment and redeploy. The simulator remains available.';

export function authErrorMessage(error: unknown): string {
  const code = (error as {code?: string} | null)?.code;
  switch (code) {
    case 'auth/popup-blocked': return 'The Google popup was blocked. Allow popups for this site, then try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request': return 'Google sign-in was cancelled. You can keep using the simulator or try again.';
    case 'auth/unauthorized-domain': return 'This domain is not authorized. Add this site hostname to Firebase Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-allowed': return 'Google sign-in is not enabled. Enable Google in Firebase Authentication → Sign-in method and set a support email.';
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.': return 'The Firebase Web API key is invalid. Check VITE_FIREBASE_API_KEY in the build environment and redeploy.';
    case 'auth/network-request-failed': return 'Unable to reach Google/Firebase. Check your connection and try again.';
    default: return 'Account authentication failed. Try again; check Firebase provider, authorized domains and Web API key settings if it persists.';
  }
}
