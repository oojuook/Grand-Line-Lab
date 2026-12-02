import {describe, expect, it} from 'vitest';
import {authErrorMessage, isMaster, type AuthIdentity} from './model';

const google: AuthIdentity = {uid: 'uid', emailVerified: true, providerData: [{providerId: 'google.com'}]};
const claims = {master: true, email_verified: true, firebase: {sign_in_provider: 'google.com'}};

describe('master requires a verified Google token and exact boolean custom claim', () => {
  it('accepts the verified Google master claim', () => expect(isMaster(google, claims)).toBe(true));
  it('rejects absent claims', () => expect(isMaster(google, {})).toBe(false));
  it.each([false, 'true', 1, null, undefined])('rejects non-true master value %s', master => expect(isMaster(google, {...claims, master})).toBe(false));
  it('rejects signed-out users', () => expect(isMaster(null, claims)).toBe(false));
  it('rejects unverified user identity', () => expect(isMaster({...google, emailVerified: false}, claims)).toBe(false));
  it('rejects unverified token email', () => expect(isMaster(google, {...claims, email_verified: false})).toBe(false));
  it('rejects a non-Google linked identity', () => expect(isMaster({...google, providerData: [{providerId: 'password'}]}, claims)).toBe(false));
  it('rejects a password session even with Google linked', () => expect(isMaster(google, {...claims, firebase: {sign_in_provider: 'password'}})).toBe(false));
  it('never authorizes based on email', () => expect(isMaster(google, {email: 'operator@example.test', email_verified: true})).toBe(false));
});

describe('configuration guidance', () => {
  it.each([
    ['auth/popup-blocked', 'Allow popups'],
    ['auth/unauthorized-domain', 'Authorized domains'],
    ['auth/operation-not-allowed', 'Enable Google'],
    ['auth/invalid-api-key', 'VITE_FIREBASE_API_KEY'],
    ['auth/network-request-failed', 'connection'],
    ['auth/popup-closed-by-user', 'cancelled'],
  ])('explains %s', (code, message) => expect(authErrorMessage({code})).toContain(message));
  it('does not expose SDK error contents', () => expect(authErrorMessage({message: 'sensitive details'})).not.toContain('sensitive details'));
});
