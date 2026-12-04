import type {User} from 'firebase/auth';
import type {Config, Trial} from './engine';

// Thin typed client for the server routes. Nothing here computes or trusts an
// entitlement locally: the browser only renders what the server returned.
export type Entitlement = {
  active: boolean;
  plan: string | null;
  source: string | null;
  expiresAt: string | null;
  owner: boolean;
  quarantined: boolean;
};

export type SimResult = {
  runId: string;
  config: Config;
  n: number;
  hits: number[];
  ready: number[];
  mulligans: number;
  interval: [number, number];
  elapsed: number;
  exact: number | null;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
    super(message || code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const friendly: Record<string, string> = {
  checkout_payment_review: 'Payment under review. Contact the owner; purchases are paused.',
  setup_incomplete: 'Paid access is not configured on this deployment yet.',
  key_mode_mismatch: 'Billing keys do not match the expected Stripe mode.',
  tax_review_required: 'Live billing is blocked until tax settings are reviewed.',
  payment_required: 'An active plan is required for this action.',
  rate_limited: 'Too many requests. Please try again later.',
  origin_rejected: 'This request was rejected for security reasons.',
  already_subscribed: 'This account already has an active subscription.',
  account_review: 'Billing review is in progress for this account. Purchases are paused.',
  runs_too_large: 'This run asks for more simulations than this deployment allows.',
  no_customer: 'No billing profile exists for this account yet.',
  invalid_token: 'Your Google session expired. Sign in again.',
  unauthorized: 'Sign in with Google to continue.',
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return friendly[error.code] ?? error.message;
  if (error instanceof TypeError) return 'The server could not be reached. Check your connection and retry.';
  return error instanceof Error ? error.message : 'Something went wrong.';
}

async function call<T>(path: string, init: RequestInit, user?: User | null): Promise<T> {
  const token = user ? await user.getIdToken() : '';
  const headers: Record<string, string> = {...(init.body ? {'Content-Type': 'application/json'} : {})};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, {...init, headers: {...headers, ...(init.headers as Record<string, string> | undefined)}});
  let body: Record<string, unknown> = {};
  try { body = await response.json() as Record<string, unknown>; } catch { /* non-JSON error page */ }
  if (!response.ok) {
    const code = typeof body.error === 'string' ? body.error : `http_${response.status}`;
    const message = typeof body.message === 'string' ? body.message : '';
    const {error: _code, message: _message, ...extra} = body;
    throw new ApiError(response.status, code, message, extra);
  }
  return body as T;
}

export const fetchEntitlement = (user: User) => call<Entitlement>('/api/entitlement', {method: 'GET'}, user);

export const requestId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);

export const createCheckout = (user: User, plan: string) =>
  call<{url: string}>('/api/checkout', {method: 'POST', body: JSON.stringify({plan, requestId: requestId()})}, user);

export const openPortal = (user: User) => call<{url: string}>('/api/portal', {method: 'POST', body: '{}'}, user);

export const runSimulation = (user: User, config: Config, signal?: AbortSignal) =>
  call<{runId: string; result: Omit<SimResult, 'runId' | 'exact'>; exact: number | null}>(
    '/api/simulate',
    {method: 'POST', body: JSON.stringify({config}), signal},
    user,
  );

export const loadTrial = (user: User, runId: string, trial: number, maxTurns: number, signal?: AbortSignal) =>
  call<{trial: Trial}>(
    '/api/replay',
    {method: 'POST', body: JSON.stringify({runId, trial, maxTurns}), signal},
    user,
  );

export type FreeEmailEntry = {emailHash: string; mask: string; active: boolean; updatedAt: string | null};

export const listFreeEmails = (user: User) => call<{entries: FreeEmailEntry[]}>('/api/owner-access', {method: 'GET'}, user);

export const changeFreeEmail = (user: User, action: 'grant' | 'revoke', email: string) =>
  call<{emailHash: string}>('/api/owner-access', {method: 'POST', body: JSON.stringify({action, email})}, user);

export const recoverQuarantine = (user: User, paymentIntentId: string, note: string) =>
  call<{uid: string; cleared: boolean}>('/api/owner-access', {method: 'POST', body: JSON.stringify({action: 'recover', paymentIntentId, note})}, user);
