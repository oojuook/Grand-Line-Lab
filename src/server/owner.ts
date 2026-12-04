import {normalizeEmail} from './allowlist';

// Owner-side e-mail validation. Kept pure so it is unit-tested without Firebase.
const SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function changeFreeEmail(action: 'grant' | 'revoke', raw: string): {ok: true; email: string} | {ok: false; code: string; message: string} {
  const email = normalizeEmail(raw);
  if (!email || email.length > 254 || !SHAPE.test(email)) return {ok: false, code: 'invalid_email', message: 'Enter a valid e-mail address.'};
  if (action !== 'grant' && action !== 'revoke') return {ok: false, code: 'invalid_action', message: 'Choose grant or revoke.'};
  return {ok: true, email};
}
