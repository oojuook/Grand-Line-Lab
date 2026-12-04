import {createHash} from 'node:crypto';

// Server-only allowlist identity: NFC + trim + lower-case, then keyed SHA-256
// (HMAC with a server pepper) hex. Raw e-mails are never stored for the free
// list, and without the pepper the hash cannot be brute-forced from a stolen DB.
export function normalizeEmail(email: string): string {
  return email.normalize('NFC').trim().toLowerCase();
}

export function isEmailShape(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.trim() === email && email.length <= 254;
}

export function emailHash(email: string, pepper: string): string {
  if (!pepper) throw new Error('An e-mail hash pepper is required.');
  return createHash('sha256').update(`${pepper}\u0000${normalizeEmail(email)}`, 'utf8').digest('hex');
}

// Display-only mask kept alongside the hash so an owner can recognise entries.
export function maskEmail(email: string): string {
  const normalized = normalizeEmail(email);
  const [local, domain] = normalized.split('@');
  if (!domain) return 'invalid';
  const head = local.slice(0, 1);
  const tail = local.length > 1 ? '*' : '';
  return `${head}${tail}@${domain}`;
}
