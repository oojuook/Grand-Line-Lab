// Pure Stripe plan mapping/validation. No SDK import so it is unit-testable
// without network or credentials. Prices are SGD 10/month, SGD 100/year and the
// same amounts as one-time prepaid calendar month/year.
import {PUBLIC_PLAN_CATALOG} from '../billing-plans';
export type {PlanKey} from '../billing-plans';
import type {PlanKey} from '../billing-plans';

export type PlanConfig = {
  mode: 'subscription' | 'payment';
  priceKey: 'priceMonthly' | 'priceYearly' | 'pricePrepaidMonth' | 'pricePrepaidYear';
  amount: number;
  currency: 'sgd';
  duration: {months?: number; years?: number} | null;
};

export const PLANS: Record<PlanKey, PlanConfig> = {
  monthly: {...PUBLIC_PLAN_CATALOG.monthly, mode: 'subscription', priceKey: 'priceMonthly', duration: null},
  yearly: {...PUBLIC_PLAN_CATALOG.yearly, mode: 'subscription', priceKey: 'priceYearly', duration: null},
  prepaid_month: {...PUBLIC_PLAN_CATALOG.prepaid_month, mode: 'payment', priceKey: 'pricePrepaidMonth', duration: {months: 1}},
  prepaid_year: {...PUBLIC_PLAN_CATALOG.prepaid_year, mode: 'payment', priceKey: 'pricePrepaidYear', duration: {years: 1}},
};

export const isPlanKey = (value: unknown): value is PlanKey =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(PLANS, value);

export function priceIdForPlan(env: {[K in PlanConfig['priceKey']]: string}, plan: PlanKey): string {
  return env[PLANS[plan].priceKey];
}

export function planForPriceId(env: {[K in PlanConfig['priceKey']]: string}, priceId: string): PlanKey | null {
  for (const plan of Object.keys(PLANS) as PlanKey[]) if (env[PLANS[plan].priceKey] === priceId) return plan;
  return null;
}

export function allowedPriceIds(env: {[K in PlanConfig['priceKey']]: string}): string[] {
  return (Object.keys(PLANS) as PlanKey[]).map(plan => env[PLANS[plan].priceKey]);
}

// Stripe's newer API exposes the billing period on each subscription item.
// Read the actual items first and only fall back to the legacy top-level field.
type SubscriptionLike = {
  status?: string;
  current_period_end?: number;
  items?: {data?: {current_period_end?: number; price?: {id?: string}}[]};
};
export function periodEndFromSubscription(sub: SubscriptionLike): Date | null {
  const ends = (sub.items?.data ?? []).map(item => item.current_period_end).filter((value): value is number => Number.isFinite(value));
  const end = ends.length ? Math.max(...ends) : Number.isFinite(sub.current_period_end) ? sub.current_period_end! : 0;
  const date = new Date(end * 1000);
  return end > 0 && Number.isFinite(date.getTime()) ? date : null;
}

export function subscriptionStatusActive(status: unknown): boolean {
  return status === 'active' || status === 'trialing';
}

export function subscriptionPriceIds(sub: {items?: {data?: {price?: {id?: string}}[]}}): string[] {
  return (sub.items?.data ?? []).map(item => item.price?.id).filter((id): id is string => !!id);
}

export type SessionLike = {
  id?: string;
  mode?: string;
  livemode?: boolean;
  currency?: string | null;
  amount_total?: number | null;
  payment_status?: string;
  metadata?: {plan?: string; uid?: string} | null;
  client_reference_id?: string | null;
  line_items?: {data?: {quantity?: number | null; price?: {id?: string} | null}[]} | null;
  payment_intent?: string | {id?: string} | null;
  subscription?: string | {id?: string} | null;
};

// A paid session must match the exact plan (mode), environment (livemode),
// expected price and quantity. Success URLs never grant anything.
export function verifyPaidSession(input: {
  session: SessionLike;
  plan: PlanKey;
  env: {[K in PlanConfig['priceKey']]: string};
  expectedLivemode: boolean;
}): {ok: true} | {ok: false; reason: string} {
  const {session, plan, env, expectedLivemode} = input;
  const config = PLANS[plan];
  if (session.mode !== config.mode) return {ok: false, reason: 'mode_mismatch'};
  if (session.livemode !== expectedLivemode) return {ok: false, reason: 'livemode_mismatch'};
  if (session.metadata?.plan !== plan) return {ok: false, reason: 'plan_mismatch'};
  if (session.currency !== config.currency) return {ok: false, reason: 'currency_mismatch'};
  const expectedPrice = priceIdForPlan(env, plan);
  const lineItems = session.line_items?.data ?? [];
  if (lineItems.length !== 1 || lineItems[0]?.quantity !== 1) return {ok: false, reason: 'line_items_mismatch'};
  const linePrice = lineItems[0]?.price?.id;
  // A missing/expanded-away price can never be treated as a match.
  if (!linePrice) return {ok: false, reason: 'price_missing'};
  if (linePrice !== expectedPrice) return {ok: false, reason: 'price_mismatch'};
  if (session.amount_total !== config.amount) return {ok: false, reason: 'amount_mismatch'};
  return {ok: true};
}

// Only a genuinely paid session is fulfilled. `no_payment_required` (a fully
// discounted session) must never grant paid access.
export function sessionPaid(session: SessionLike): boolean {
  return session.payment_status === 'paid';
}
