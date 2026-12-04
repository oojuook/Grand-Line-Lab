import {adminAuth} from './firebase-admin';
import {HttpError, header, type ApiRequest} from './http';
import {SetupError} from '../env';

export type AuthUser = {uid: string; email: string; emailVerified: true; claims: Record<string, unknown>};

// Every privileged route verifies a Firebase ID token with revocation checks and
// requires a verified Google session. Email from the token is the only email
// identity the server trusts; clients can never send their own email/uid.
export async function authenticate(req: ApiRequest): Promise<AuthUser> {
  const authorization = header(req, 'authorization') ?? '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in with Google to continue.');
  let decoded: Record<string, unknown>;
  try {
    decoded = await adminAuth().verifyIdToken(token, true) as unknown as Record<string, unknown>;
  } catch (error) {
    // A misconfigured server must not masquerade as an expired user session.
    if (error instanceof SetupError) throw error;
    const code = (error as {code?: string}).code ?? '';
    if (!['auth/id-token-expired', 'auth/id-token-revoked', 'auth/invalid-id-token', 'auth/argument-error', 'auth/user-disabled', 'auth/user-not-found'].includes(code)) {
      throw new SetupError('auth_service_unavailable', 'Firebase authentication service unavailable.');
    }
    throw new HttpError(401, 'invalid_token', 'Your session is invalid or expired. Sign in again.');
  }
  const firebase = decoded.firebase as {sign_in_provider?: unknown} | undefined;
  const email = typeof decoded.email === 'string' ? decoded.email.trim() : '';
  if (decoded.email_verified !== true) throw new HttpError(403, 'email_unverified', 'A verified email is required.');
  if (firebase?.sign_in_provider !== 'google.com') throw new HttpError(403, 'google_required', 'Sign in with Google to continue.');
  if (!email) throw new HttpError(403, 'email_missing', 'A verified Google email address is required.');
  const uid = typeof decoded.uid === 'string' ? decoded.uid : typeof decoded.sub === 'string' ? decoded.sub : '';
  if (!uid) throw new HttpError(401, 'invalid_token', 'Your session is invalid. Sign in again.');
  return {uid, email, emailVerified: true, claims: decoded};
}
