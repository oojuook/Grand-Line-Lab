import Stripe from 'stripe';
import type {ServerEnv} from '../env';
import {HttpError} from './http';

let cached: {key: string; client: Stripe} | null = null;

// StripeClient instance only. The deprecated global key pattern is not used.
export function stripeClient(env: ServerEnv): Stripe {
  if (cached && cached.key === env.stripeSecretKey) return cached.client;
  const client = new Stripe(env.stripeSecretKey, {apiVersion: '2026-11-18.endive', maxNetworkRetries: 2, timeout: 15000, appInfo: {name: 'grand-line-lab', version: '1.0.0'}});
  cached = {key: env.stripeSecretKey, client};
  return client;
}

// Signature failures are client-visible 400s (Stripe retries them); a missing
// secret is a server setup failure (503), never a silent accept.
export function verifyWebhookSignature(payload: Buffer, signature: string | undefined, secret: string, client: Stripe): Stripe.Event {
  if (!signature) throw new HttpError(400, 'missing_signature', 'Stripe signature header is missing.');
  try {
    return client.webhooks.constructEvent(payload, signature, secret);
  } catch {
    throw new HttpError(400, 'invalid_signature', 'Stripe webhook signature is invalid.');
  }
}
