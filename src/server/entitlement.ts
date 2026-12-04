// Pure entitlement resolution. The browser never decides this; the server
// combines: exact owner email (server env) -> hashed free-access allowlist ->
// paid Firestore document (subscription or stacked prepaid grants).
// Master claims deliberately do NOT grant free access or owner management.
import {addCalendarMonths, addCalendarYears} from './dates';
export type Plan = 'monthly' | 'yearly' | 'prepaid_month' | 'prepaid_year' | 'owner' | 'master';
export type EntitlementSource = 'stripe' | 'prepaid' | 'owner_email' | 'free_email';
export type EntitlementDoc = {
  active?: unknown;
  plan?: unknown;
  source?: unknown;
  expiresAt?: {toDate?: () => Date} | null;
  quarantine?: unknown;
  quarantined?: unknown; // Legacy fail-closed migration compatibility.
  updatedAt?: unknown;
};
export type EntitlementView = {
  active: boolean;
  plan: Plan | null;
  source: EntitlementSource | null;
  expiresAt: string | null;
  owner: boolean;
  quarantined: boolean;
};

export const PAID_PLANS: readonly Plan[] = ['monthly', 'yearly', 'prepaid_month', 'prepaid_year'];

const toDate = (value: EntitlementDoc['expiresAt']): Date | null => {
  if (!value || typeof value.toDate !== 'function') return null;
  const date = value.toDate();
  return Number.isFinite(date.getTime()) ? date : null;
};

export function resolveEntitlement(input: {
  tokenEmail?: string | null;
  ownerEmail: string;
  emailHash: string;
  allowlisted: boolean;
  doc?: EntitlementDoc | null;
  now: Date;
}): EntitlementView {
  const {tokenEmail, ownerEmail, allowlisted, doc, now} = input;
  if (tokenEmail && tokenEmail === ownerEmail) {
    return {active: true, plan: 'owner', source: 'owner_email', expiresAt: null, owner: true, quarantined: false};
  }
  const quarantined = !!doc?.quarantine || doc?.quarantined === true;
  if (allowlisted) {
    return {active: true, plan: null, source: 'free_email', expiresAt: null, owner: false, quarantined};
  }
  const plan = typeof doc?.plan === 'string' && (PAID_PLANS as readonly string[]).includes(doc.plan) ? doc.plan as Plan : null;
  const source = doc?.source === 'stripe' || doc?.source === 'prepaid' ? doc.source : null;
  const expiry = toDate(doc?.expiresAt);
  const active = !!doc && doc.active === true && !quarantined && plan !== null && source !== null
    && expiry !== null && expiry.getTime() > now.getTime();
  return {
    active,
    plan: active ? plan : null,
    source: active ? source : null,
    expiresAt: active && expiry ? expiry.toISOString() : null,
    owner: false,
    quarantined,
  };
}

// Persisted summary inside entitlements/{uid}; the resolver above only trusts
// top-level active/plan/source/expiresAt/quarantined.
export type SubscriptionState = {
  id: string;
  status: string;
  priceId: string;
  periodEnd: Date;
  livemode: boolean;
  plan: 'monthly' | 'yearly';
};
export type PrepaidGrant = {
  id: string;
  plan: 'prepaid_month' | 'prepaid_year';
  from: Date;
  to: Date;
  purchasedAt?: Date; // Legacy records without this use their original from bound.
  status: 'active' | 'revoked';
  sessionId: string;
  paymentIntentId: string;
};
export type EntitlementSummary = {
  active: boolean;
  plan: Plan | null;
  source: 'stripe' | 'prepaid' | null;
  expiresAt: Date | null;
};

// Entitlement is the later of: an active, allowed-price subscription's actual
// item period end, and the last active prepaid grant. A quarantine (refund on a
// subscription, dispute, early fraud warning) disables everything until a fresh
// Stripe state is reviewed/written.
export function recomputeEntitlement(input: {
  subscription?: SubscriptionState | null;
  grants?: PrepaidGrant[];
  quarantined?: boolean;
  now: Date;
}): EntitlementSummary {
  const {subscription, grants = [], quarantined = false, now} = input;
  if (quarantined) return {active: false, plan: null, source: null, expiresAt: null};
  const subscriptionEnd = subscription && subscription.status === 'active'
    && subscription.periodEnd.getTime() > now.getTime() ? subscription.periodEnd : null;
  const prepaidEnd = grants
    .filter(grant => grant.status === 'active' && grant.to.getTime() > now.getTime())
    .reduce<Date | null>((latest, grant) => !latest || grant.to.getTime() > latest.getTime() ? grant.to : latest, null);
  if (subscriptionEnd && (!prepaidEnd || subscriptionEnd.getTime() >= prepaidEnd.getTime())) {
    return {active: true, plan: subscription!.plan, source: 'stripe', expiresAt: subscriptionEnd};
  }
  if (prepaidEnd) {
    const last = grants.filter(grant => grant.status === 'active').sort((a, b) => b.to.getTime() - a.to.getTime())[0];
    return {active: true, plan: last.plan, source: 'prepaid', expiresAt: prepaidEnd};
  }
  return {active: false, plan: null, source: null, expiresAt: null};
}


// Re-chain after revocation, bounded by each purchase time. Stacked purchases
// compact together; later purchases never move into an earlier expired gap.
// Legacy records preserve their original start as a conservative lower bound.
export function rechainGrants<T extends {plan: 'prepaid_month' | 'prepaid_year'; from: Date; to: Date; purchasedAt?: Date; status: 'active' | 'revoked'; id: string}>(grants: T[]): T[] {
  const active = grants.filter(grant => grant.status === 'active');
  if (!active.length) return grants;
  const anchor = active.reduce((earliest, grant) => grant.from.getTime() < earliest.getTime() ? grant.from : earliest, active[0].from);
  let cursor = anchor;
  const order = [...active].sort((a, b) => a.from.getTime() - b.from.getTime() || a.id.localeCompare(b.id));
  const chain = new Map<string, {from: Date; to: Date}>();
  for (const grant of order) {
    // Never move a later purchase into a gap before it was actually bought.
    // Legacy grants conservatively preserve their original start as lower bound.
    const from = new Date(Math.max(cursor.getTime(), (grant.purchasedAt ?? grant.from).getTime()));
    const to = grant.plan === 'prepaid_month' ? addCalendarMonths(from, 1) : addCalendarYears(from, 1);
    chain.set(grant.id, {from, to});
    cursor = to;
  }
  return grants.map(grant => grant.status === 'active' ? {...grant, ...chain.get(grant.id)!} : grant);
}
