import {FieldValue, Timestamp, type DocumentData, type Transaction} from 'firebase-admin/firestore';
import {randomUUID} from 'node:crypto';
import type Stripe from 'stripe';
import {adminDb} from './firebase-admin';
import {HttpError} from './http';
import {emailHash, maskEmail, normalizeEmail} from '../allowlist';
import {stackExpiry} from '../dates';
import {rechainGrants, recomputeEntitlement, resolveEntitlement, type EntitlementSummary, type EntitlementView, type PrepaidGrant, type SubscriptionState} from '../entitlement';
import {PLANS, periodEndFromSubscription, planForPriceId, type PlanKey} from '../stripe-plans';
import {readServerEnv, type ServerEnv} from '../env';
import {SEED_CHUNK, decodeSeeds, encodeSeeds} from '../seeds';

const db = () => adminDb();
const scope = () => readServerEnv().livemodeLabel;
const col = (name: string) => db().collection('billing').doc(scope()).collection(name);
const entitlementRef = (uid: string) => col('entitlements').doc(uid);
const ledgerRef = (uid: string) => col('prepaidLedger').doc(uid);
const subscriptionRef = (id: string) => col('subscriptions').doc(id);
const customerRef = (uid: string) => col('stripeCustomers').doc(uid);
const customerByCustomerRef = (id: string) => col('stripeCustomersByCustomer').doc(id);
const allowlistRef = (hash: string) => col('freeEmailAllowlist').doc(hash);
const auditRef = () => col('freeEmailAudit').doc();
const alerts = () => col('alerts');
const paymentRef = (key: string) => col('payments').doc(key);
const paymentByIntentRef = (intent: string) => col('paymentsByIntent').doc(intent);
const pendingRiskRef = (intent: string) => col('pendingRisk').doc(intent);
const runRef = (id: string) => col('runs').doc(id);
const runChunkRef = (id: string, chunk: number) => runRef(id).collection('seedChunks').doc(String(chunk));
const rateRef = (kind: string, uid: string) => db().collection('rateLimits').doc(`${scope()}:${kind}:${uid}`);
const eventRef = (id: string) => col('stripeEvents').doc(id);
const mirrorRef = (uid: string) => db().collection('users').doc(uid).collection('billing').doc(scope());
const checkoutRef = (uid: string) => col('checkouts').doc(uid);
export const MAX_GRANT_DOCS = 400;
const dateOf = (value: unknown): Date | null => value instanceof Timestamp ? value.toDate() : value && typeof (value as {toDate?: unknown}).toDate === 'function' ? (value as {toDate: () => Date}).toDate() : null;
const ts = (date: Date | null) => date ? Timestamp.fromDate(date) : null;
function readSubscription(data: DocumentData | undefined): SubscriptionState | null {
  const sub = data?.subscription;
  const end = dateOf(sub?.periodEnd);
  if (!end || !sub?.id || !sub?.priceId || !['monthly', 'yearly'].includes(sub.plan)) return null;
  return {id: sub.id, priceId: sub.priceId, status: sub.status, plan: sub.plan, periodEnd: end, livemode: sub.livemode === true};
}
function readGrants(data: DocumentData | undefined): PrepaidGrant[] {
  return (Array.isArray(data?.grants) ? data.grants : []).flatMap((g: DocumentData) => {
    const from = dateOf(g.from), to = dateOf(g.to);
    return from && to && ['prepaid_month', 'prepaid_year'].includes(g.plan) && ['active', 'revoked'].includes(g.status) ? [{...g, from, to, purchasedAt: dateOf(g.purchasedAt) ?? from} as PrepaidGrant] : [];
  });
}
const grantsToDoc = (grants: PrepaidGrant[]) => grants.map(g => ({ ...g, from: ts(g.from), to: ts(g.to), purchasedAt: ts(g.purchasedAt ?? g.from) }));
const hasRisk = (data?: DocumentData) => !!data?.quarantine || data?.quarantined === true;
const summaryFields = (s: EntitlementSummary, now: Date) => ({active: s.active, plan: s.plan, source: s.source, expiresAt: ts(s.expiresAt), updatedAt: ts(now)});
function writeMirror(tx: Transaction, uid: string, s: EntitlementSummary, now: Date) {
  tx.set(mirrorRef(uid), {schemaVersion: 1, active: s.active, plan: s.plan ?? 'none', expiresAt: ts(s.expiresAt), updatedAt: ts(now)});
}
const markEvent = (tx: Transaction, id: string, type: string, livemode: boolean, outcome: string) => tx.set(eventRef(id), {type, livemode, outcome, processedAt: FieldValue.serverTimestamp()});
const blockedSummary: EntitlementSummary = {active: false, plan: null, source: null, expiresAt: null};
function quarantineAccount(tx: Transaction, uid: string, data: DocumentData | undefined, risk: DocumentData, now: Date) {
  // Preserve subscription and purchased ledger for audited recovery. Never cancel Stripe billing here.
  tx.set(entitlementRef(uid), {...summaryFields(blockedSummary, now), quarantine: data?.quarantine ?? {reason: risk.reason, paymentIntentId: risk.paymentIntentId, eventId: risk.eventId, at: ts(now)}}, {merge: true});
  writeMirror(tx, uid, blockedSummary, now);
}
export async function addAlert(type: string, message: string, details: Record<string, unknown> = {}, key?: string): Promise<void> {
  await (key ? alerts().doc(key) : alerts().doc()).set({type, message, ...details, createdAt: FieldValue.serverTimestamp()});
  console.error('SECURITY ALERT', type);
}
export async function getEntitlementView(uid: string, email: string, env: ServerEnv, now = new Date()): Promise<{view: EntitlementView; doc: DocumentData | undefined}> {
  const hash = emailHash(email, env.emailHashPepper);
  const [allow, ent] = await Promise.all([allowlistRef(hash).get(), entitlementRef(uid).get()]);
  const doc = ent.data();
  return {doc, view: resolveEntitlement({tokenEmail: normalizeEmail(email), ownerEmail: normalizeEmail(env.ownerEmail), emailHash: hash, allowlisted: allow.data()?.active === true, doc, now})};
}
export async function setFreeEmailAccess(input: {action: 'grant' | 'revoke'; targetEmail: string; ownerEmail: string; ownerUid: string; env: ServerEnv; now?: Date}): Promise<{hash: string}> {
  const now = input.now ?? new Date(), target = normalizeEmail(input.targetEmail), hash = emailHash(target, input.env.emailHashPepper), ownerHash = emailHash(input.ownerEmail, input.env.emailHashPepper), mask = maskEmail(target);
  await db().runTransaction(async tx => {
    const existing = (await tx.get(allowlistRef(hash))).data();
    tx.set(allowlistRef(hash), {mask, active: input.action === 'grant', updatedAt: ts(now), grantedAt: input.action === 'grant' ? existing?.grantedAt ?? ts(now) : existing?.grantedAt ?? null, grantedByHash: input.action === 'grant' ? ownerHash : existing?.grantedByHash ?? null, revokedAt: input.action === 'revoke' ? ts(now) : null});
    tx.set(auditRef(), {action: input.action, emailHash: hash, mask, actorUid: input.ownerUid, actorEmailHash: ownerHash, at: ts(now)});
  });
  return {hash};
}
export async function listFreeEmailAccess(): Promise<{emailHash: string; mask: string; active: boolean; updatedAt: string | null}[]> {
  const snap = await col('freeEmailAllowlist').orderBy('updatedAt', 'desc').limit(200).get();
  return snap.docs.map(d => ({emailHash: d.id, mask: d.data().mask ?? '—', active: d.data().active === true, updatedAt: dateOf(d.data().updatedAt)?.toISOString() ?? null}));
}
export async function claimCustomer(uid: string, customerId: string): Promise<void> {
  if (!customerId) throw new HttpError(400, 'customer_missing', 'Stripe customer id is missing.');
  await db().runTransaction(async tx => {
    const [a, b] = await Promise.all([tx.get(customerRef(uid)), tx.get(customerByCustomerRef(customerId))]);
    if ((a.exists && a.data()?.customerId !== customerId) || (b.exists && b.data()?.uid !== uid)) throw new HttpError(409, 'customer_conflict', 'Stripe customer primary binding conflicts. Operator review required.');
    tx.set(customerRef(uid), {customerId, updatedAt: FieldValue.serverTimestamp()});
    tx.set(customerByCustomerRef(customerId), {uid, primary: true, updatedAt: FieldValue.serverTimestamp()});
  });
}
export async function customerForUid(uid: string): Promise<string | null> { return (await customerRef(uid).get()).data()?.customerId ?? null; }
export async function uidForCustomer(id: string): Promise<string | null> {
  const uid = (await customerByCustomerRef(id).get()).data()?.uid;
  return uid && await customerForUid(uid) === id ? uid : null;
}
export async function markIgnoredEvent(id: string, type: string, livemode: boolean, outcome: string): Promise<void> {
  await db().runTransaction(async tx => { if (!(await tx.get(eventRef(id))).exists) markEvent(tx, id, type, livemode, outcome); });
}
export async function confirmCheckout(input: {eventId: string; eventType: string; livemode: boolean; uid: string; customerId: string; eventAt?: number; now?: Date}): Promise<{duplicate: boolean}> {
  if (await uidForCustomer(input.customerId) !== input.uid) throw new HttpError(503, 'binding_pending', 'Customer binding pending.');
  return db().runTransaction(async tx => {
    if ((await tx.get(eventRef(input.eventId))).exists) return {duplicate: true};
    markEvent(tx, input.eventId, input.eventType, input.livemode, 'checkout_confirmed');
    return {duplicate: false};
  });
}

export type CheckoutAttempt = {id: string; plan: PlanKey; params: Stripe.Checkout.SessionCreateParams; sessionId: string | null};
// One durable UID-wide lock, including prepaid: client random request IDs are not authority.
export async function reserveCheckout(uid: string, plan: PlanKey, makeParams: (id: string) => Stripe.Checkout.SessionCreateParams): Promise<CheckoutAttempt> {
  const id = randomUUID();
  return db().runTransaction(async tx => {
    const [lock, ent, ledger] = await Promise.all([tx.get(checkoutRef(uid)), tx.get(entitlementRef(uid)), tx.get(ledgerRef(uid))]);
    if (hasRisk(ent.data())) throw new HttpError(409, 'account_review', 'Purchases paused pending billing review.');
    const old = lock.data() as CheckoutAttempt | undefined;
    if (old) return old;
    // Retain every purchased duration. Stop BEFORE money is accepted, reserving a spare slot.
    if (PLANS[plan].mode === 'payment' && readGrants(ledger.data()).length >= MAX_GRANT_DOCS - 1) throw new HttpError(409, 'ledger_capacity', 'Prepaid ledger needs operator archival before further purchases.');
    const next: CheckoutAttempt = {id, plan, params: makeParams(id), sessionId: null};
    tx.set(checkoutRef(uid), next);
    return next;
  });
}
export async function saveCheckoutSession(uid: string, id: string, sessionId: string): Promise<void> {
  await db().runTransaction(async tx => {
    const snap = await tx.get(checkoutRef(uid));
    if (snap.data()?.id !== id) throw new HttpError(409, 'checkout_conflict', 'Checkout attempt changed.');
    tx.update(checkoutRef(uid), {sessionId});
  });
}
export async function releaseCheckout(uid: string, id: string): Promise<void> {
  await db().runTransaction(async tx => { if ((await tx.get(checkoutRef(uid))).data()?.id === id) tx.delete(checkoutRef(uid)); });
}

type EventInput = {eventId: string; eventType: string; livemode: boolean; uid: string; eventAt?: number; now?: Date};
export async function grantPrepaid(input: EventInput & {plan: 'prepaid_month' | 'prepaid_year'; sessionId: string; paymentIntentId: string; customerId?: string | null; env: ServerEnv}): Promise<{duplicate: boolean; blockedByRisk?: boolean}> {
  const now = input.now ?? new Date(), key = `prepaid:${input.sessionId}`;
  return db().runTransaction(async tx => {
    const [event, ent, ledger, payment, risk, intent] = await Promise.all([tx.get(eventRef(input.eventId)), tx.get(entitlementRef(input.uid)), tx.get(ledgerRef(input.uid)), tx.get(paymentRef(key)), tx.get(pendingRiskRef(input.paymentIntentId)), tx.get(paymentByIntentRef(input.paymentIntentId))]);
    if (event.exists) return {duplicate: true};
    if (intent.exists && intent.data()?.key !== key) throw new HttpError(409, 'receipt_conflict', 'PaymentIntent already has a different receipt.');
    if (payment.exists) {
      if (payment.data()?.uid !== input.uid) throw new HttpError(409, 'receipt_conflict', 'Receipt owner conflict.');
      markEvent(tx, input.eventId, input.eventType, input.livemode, 'duplicate_purchase'); return {duplicate: true};
    }
    const data = ent.data(), grants = readGrants(ledger.data());
    // Never commit an event as processed if paid time cannot be stored.
    if (grants.length >= MAX_GRANT_DOCS) throw new HttpError(503, 'ledger_capacity', 'Paid receipt pending operator archival.');
    const blocked = (risk.exists && risk.data()?.resolved !== true) || hasRisk(data);
    const latest = grants.filter(g => g.status === 'active').reduce<Date | null>((a, g) => !a || g.to > a ? g.to : a, null);
    const {from, to} = stackExpiry(now, latest, input.plan === 'prepaid_month' ? {months: 1} : {years: 1});
    const next = [...grants, {id: `grant:${input.sessionId}`, plan: input.plan, from, to, purchasedAt: now, status: (risk.exists && risk.data()?.resolved !== true) ? 'revoked' as const : 'active' as const, sessionId: input.sessionId, paymentIntentId: input.paymentIntentId}];
    const summary = recomputeEntitlement({subscription: readSubscription(data), grants: next, quarantined: blocked, now});
    tx.set(ledgerRef(input.uid), {grants: grantsToDoc(next), updatedAt: ts(now)});
    tx.set(entitlementRef(input.uid), {...summaryFields(summary, now), prepaid: {plan: input.plan, endsAt: ts(to)}}, {merge: true});
    if ((risk.exists && risk.data()?.resolved !== true)) quarantineAccount(tx, input.uid, data, risk.data()!, now); else writeMirror(tx, input.uid, summary, now);
    tx.set(paymentRef(key), {uid: input.uid, kind: 'prepaid', plan: input.plan, sessionId: input.sessionId, paymentIntentId: input.paymentIntentId, amount: PLANS[input.plan].amount, currency: 'sgd', livemode: input.livemode, status: (risk.exists && risk.data()?.resolved !== true) ? risk.data()?.reason : 'paid', createdAt: ts(now)});
    tx.set(paymentByIntentRef(input.paymentIntentId), {key, kind: 'prepaid'});
    if ((risk.exists && risk.data()?.resolved !== true)) tx.set(pendingRiskRef(input.paymentIntentId), {uid: input.uid, receiptKey: key, consumed: true}, {merge: true});
    markEvent(tx, input.eventId, input.eventType, input.livemode, blocked ? 'recorded_quarantined' : 'granted');
    return {duplicate: false, blockedByRisk: blocked};
  });
}
type SubLike = {id: string; status?: string; items?: {data?: {current_period_end?: number; price?: {id?: string}}[]}; current_period_end?: number};
function subState(sub: SubLike, env: ServerEnv, livemode: boolean): SubscriptionState | null {
  const prices = (sub.items?.data ?? []).map(i => i.price?.id);
  const plan = prices.length === 1 ? planForPriceId(env, prices[0] ?? '') : null, end = periodEndFromSubscription(sub);
  return (plan === 'monthly' || plan === 'yearly') && end ? {id: sub.id, plan, priceId: prices[0]!, status: sub.status ?? '', periodEnd: end, livemode} : null;
}
function chooseSubscription(old: SubscriptionState | null, candidate: SubscriptionState | null, now: Date): SubscriptionState | null {
  if (!old || old.id === candidate?.id) return candidate ?? old;
  // Different subscription IDs have independent paid-through ledgers. A delayed
  // ended/older subscription snapshot must never evict the valid current one.
  if (old.status === 'active' && old.periodEnd > now) return old;
  if (candidate?.status === 'active' && candidate.periodEnd > now) return candidate;
  return old;
}
export async function applySubscription(input: EventInput & {subscription: SubLike; env: ServerEnv}): Promise<{ignored: boolean; rejected: boolean}> {
  const now = input.now ?? new Date(), sub = input.subscription, state = subState(sub, input.env, input.livemode);
  return db().runTransaction(async tx => {
    const [event, ent, ledger, stored] = await Promise.all([tx.get(eventRef(input.eventId)), tx.get(entitlementRef(input.uid)), tx.get(ledgerRef(input.uid)), tx.get(subscriptionRef(sub.id))]);
    if (event.exists) return {ignored: true, rejected: false};
    if ((stored.data()?.lastEventAt ?? 0) > (input.eventAt ?? 0)) { markEvent(tx, input.eventId, input.eventType, input.livemode, 'stale_subscription'); return {ignored: true, rejected: false}; }
    const old = readSubscription(ent.data());
    // Lifecycle cannot grant an unpaid/trial period: only validated invoice writes paidThrough.
    const paidThrough = dateOf(stored.data()?.paidThrough);
    const current = state && paidThrough ? {...state, periodEnd: new Date(Math.min(state.periodEnd.getTime(), paidThrough.getTime()))} : null;
    tx.set(subscriptionRef(sub.id), {uid: input.uid, status: sub.status ?? '', priceId: state?.priceId ?? null, lastEventAt: input.eventAt ?? 0, updatedAt: ts(now)}, {merge: true});
    const candidate = current ?? (old?.id === sub.id ? {...old, status: state ? sub.status ?? 'incomplete' : 'rejected'} : null);
    const chosen = chooseSubscription(old, candidate, now);
    const summary = recomputeEntitlement({subscription: chosen, grants: readGrants(ledger.data()), quarantined: hasRisk(ent.data()), now});
    tx.set(entitlementRef(input.uid), {...summaryFields(summary, now), subscription: chosen ? {...chosen, periodEnd: ts(chosen.periodEnd)} : ent.data()?.subscription ?? null}, {merge: true});
    writeMirror(tx, input.uid, summary, now);
    markEvent(tx, input.eventId, input.eventType, input.livemode, state ? 'subscription_synced' : 'subscription_rejected');
    return {ignored: false, rejected: !state};
  });
}
export async function applyInvoicePaid(input: EventInput & {subscription: SubLike; invoiceId: string; paymentIntentId: string; amount: number; currency: string; env: ServerEnv; validated?: boolean; invoicePeriodEnd?: number}): Promise<{duplicate: boolean; rejected: boolean}> {
  const now = input.now ?? new Date(), state = subState(input.subscription, input.env, input.livemode), key = `subinv:${input.invoiceId}`;
  // Strict no-discount/no-proration policy; webhook must validate fresh invoice graph as well.
  if (!state || !input.validated || input.currency !== 'sgd' || input.amount !== PLANS[state.plan].amount || !input.paymentIntentId || !input.invoicePeriodEnd) {
    await addAlert('invoice_review', 'Unsupported invoice requires operator review; event remains pending, never silently unpaid.', {uid: input.uid, invoiceId: input.invoiceId}, `invoice:${input.invoiceId}`);
    throw new HttpError(503, 'invoice_review', 'Invoice requires billing review.');
  }
  const paidEnd = new Date(Math.min(state.periodEnd.getTime(), input.invoicePeriodEnd * 1000));
  return db().runTransaction(async tx => {
    const [event, ent, ledger, pay, risk, intent, sub] = await Promise.all([tx.get(eventRef(input.eventId)), tx.get(entitlementRef(input.uid)), tx.get(ledgerRef(input.uid)), tx.get(paymentRef(key)), tx.get(pendingRiskRef(input.paymentIntentId)), tx.get(paymentByIntentRef(input.paymentIntentId)), tx.get(subscriptionRef(state.id))]);
    if (event.exists) return {duplicate: true, rejected: false};
    if ((pay.exists && pay.data()?.uid !== input.uid) || (intent.exists && intent.data()?.key !== key)) throw new HttpError(409, 'receipt_conflict', 'Invoice receipt conflict.');
    if (pay.exists) { markEvent(tx, input.eventId, input.eventType, input.livemode, 'duplicate_invoice'); return {duplicate: true, rejected: false}; }
    const blocked = (risk.exists && risk.data()?.resolved !== true) || hasRisk(ent.data());
    // Every invoice has an independent immutable receipt. No UID-wide stale watermark.
    tx.set(paymentRef(key), {uid: input.uid, kind: 'subscription', invoiceId: input.invoiceId, subscriptionId: state.id, paymentIntentId: input.paymentIntentId, amount: input.amount, currency: input.currency, livemode: input.livemode, status: (risk.exists && risk.data()?.resolved !== true) ? risk.data()?.reason : 'paid', periodEnd: ts(paidEnd), createdAt: ts(now)});
    tx.set(paymentByIntentRef(input.paymentIntentId), {key, kind: 'subscription'});
    tx.set(col('paidReviewReceipts').doc(input.invoiceId), {uid: input.uid, status: 'reconciled', receiptKey: key, updatedAt: ts(now)}, {merge: true});
    const oldEnd = dateOf(sub.data()?.paidThrough), newer = !oldEnd || paidEnd > oldEnd;
    const old = readSubscription(ent.data());
    const chosen = chooseSubscription(old, newer ? {...state, periodEnd: paidEnd} : null, now);
    if (newer) tx.set(subscriptionRef(state.id), {uid: input.uid, paidThrough: ts(paidEnd), latestInvoiceId: input.invoiceId, status: state.status, priceId: state.priceId, updatedAt: ts(now)}, {merge: true});
    const summary = recomputeEntitlement({subscription: chosen, grants: readGrants(ledger.data()), quarantined: blocked, now});
    tx.set(entitlementRef(input.uid), {...summaryFields(summary, now), subscription: chosen ? {...chosen, periodEnd: ts(chosen.periodEnd)} : ent.data()?.subscription ?? null}, {merge: true});
    if ((risk.exists && risk.data()?.resolved !== true)) { quarantineAccount(tx, input.uid, ent.data(), risk.data()!, now); tx.set(pendingRiskRef(input.paymentIntentId), {uid: input.uid, receiptKey: key, consumed: true}, {merge: true}); } else writeMirror(tx, input.uid, summary, now);
    markEvent(tx, input.eventId, input.eventType, input.livemode, blocked ? 'invoice_recorded_quarantined' : 'invoice_paid');
    return {duplicate: false, rejected: false};
  });
}
export async function revokePayment(input: {eventId: string; eventType: string; livemode: boolean; paymentIntentId: string; uid?: string; sourceId?: string; reason: 'refund' | 'dispute' | 'fraud'; fullRefund: boolean; eventAt?: number; now?: Date}): Promise<{handled: boolean; uid: string | null; unresolved?: boolean}> {
  const now = input.now ?? new Date();
  const result = await db().runTransaction(async tx => {
    const [event, index, pending] = await Promise.all([tx.get(eventRef(input.eventId)), tx.get(paymentByIntentRef(input.paymentIntentId)), tx.get(pendingRiskRef(input.paymentIntentId))]);
    if (event.exists) return {handled: true, uid: input.uid ?? null};
    const resolved = pending.data();
    const knownResolvedSignal = resolved?.resolved === true && input.reason === 'dispute' && Object.values(resolved.signals ?? {}).some((s: unknown) => {
      const signal = s as DocumentData;
      return signal.reason === 'dispute' && (signal.eventId === input.eventId || (!!input.sourceId && signal.sourceId === input.sourceId));
    });
    if (knownResolvedSignal) {
      markEvent(tx, input.eventId, input.eventType, input.livemode, 'resolved_dispute_replay');
      return {handled: true, uid: resolved.uid ?? null};
    }
    const key = index.data()?.key, receipt = key ? await tx.get(paymentRef(key)) : null;
    const uid = receipt?.data()?.uid ?? input.uid ?? pending.data()?.uid ?? null;
    if (input.uid && uid !== input.uid) throw new HttpError(409, 'risk_owner_conflict', 'Risk ownership conflict.');
    const [ent, ledger] = uid ? await Promise.all([tx.get(entitlementRef(uid)), tx.get(ledgerRef(uid))]) : [null, null];
    const risk = {paymentIntentId: input.paymentIntentId, uid, reason: input.reason, sourceId: input.sourceId ?? '', eventId: input.eventId, eventType: input.eventType, livemode: input.livemode, fullRefund: input.fullRefund, updatedAt: ts(now), resolved: false};
    // Durable PI risk is written in the SAME transaction as receipt/grant reads.
    // Multiple risk signals are retained individually for recovery validation.
    tx.set(pendingRiskRef(input.paymentIntentId), {...risk, signals: {...pending.data()?.signals, [input.eventId]: risk}}, {merge: true});
    if (uid) quarantineAccount(tx, uid, ent?.data(), risk, now);
    if (!receipt?.exists) return {handled: false, uid, unresolved: true};
    if (receipt.data()?.kind === 'prepaid' && input.reason === 'refund' && input.fullRefund) {
      const before = readGrants(ledger?.data());
      // Re-chain only on the first full refund, never twice for different event IDs.
      if (before.some(g => g.paymentIntentId === input.paymentIntentId && g.status === 'active')) {
        const next = rechainGrants(before.map(g => g.paymentIntentId === input.paymentIntentId ? {...g, status: 'revoked' as const} : g));
        tx.set(ledgerRef(uid!), {grants: grantsToDoc(next), updatedAt: ts(now)});
      }
    }
    tx.set(paymentRef(key), {status: input.reason, revokedAt: ts(now)}, {merge: true});
    tx.set(pendingRiskRef(input.paymentIntentId), {consumed: true, receiptKey: key}, {merge: true});
    tx.set(alerts().doc(`risk:${input.eventId}`), {type: `payment_${input.reason}`, uid, paymentIntentId: input.paymentIntentId, message: 'Account quarantined. Partial refunds require review; billing cancellation requires explicit operator action.', createdAt: ts(now)});
    markEvent(tx, input.eventId, input.eventType, input.livemode, 'risk_quarantined');
    return {handled: true, uid};
  });
  if (!result.handled) throw new HttpError(503, 'risk_pending', 'Risk persisted; retry until ownership and receipt exist.');
  return result;
}
export async function recoveryContext(paymentIntentId: string) {
  const index = (await paymentByIntentRef(paymentIntentId).get()).data();
  const receipt = index?.key ? (await paymentRef(index.key).get()).data() : null;
  if (!receipt?.uid) throw new HttpError(404, 'payment_not_found', 'No stored payment.');
  const [ent, risks] = await Promise.all([entitlementRef(receipt.uid).get(), col('pendingRisk').where('uid', '==', receipt.uid).get()]);
  return {uid: String(receipt.uid), subscriptionId: String(ent.data()?.subscription?.id ?? ''), billingReview: ent.data()?.billingReview ?? null, risks: risks.docs.map(d => ({id: d.id, ...d.data()})) as ({id: string; signals: Record<string, DocumentData>}[]) };
}
export async function clearQuarantineByPayment(input: {paymentIntentId: string; ownerUid: string; ownerEmail: string; env: ServerEnv; note: string; now?: Date; uid: string; verifiedSignals: string[]; subscription: SubscriptionState | null}): Promise<{uid: string | null}> {
  const now = input.now ?? new Date();
  await db().runTransaction(async tx => {
    const [ent, ledger, risks] = await Promise.all([tx.get(entitlementRef(input.uid)), tx.get(ledgerRef(input.uid)), tx.get(col('pendingRisk').where('uid', '==', input.uid))]);
    if (!hasRisk(ent.data()) || ent.data()?.billingReview) throw new HttpError(409, 'not_quarantined', 'Account is not recoverable through dispute policy.');
    const signals = risks.docs.flatMap(d => Object.keys(d.data().signals ?? {})).sort();
    if (!signals.length || JSON.stringify(signals) !== JSON.stringify([...input.verifiedSignals].sort())) throw new HttpError(409, 'risk_changed', 'Billing risks changed during review.');
    const grants = readGrants(ledger.data());
    // A dispute that arrived before its receipt never delivered this grant.
    // Only freshly verified WON-dispute intents may recover that owed duration;
    // stack from now/current expiry, without overlapping existing active time.
    const wonIntents = new Set(risks.docs.filter(d => Object.values(d.data().signals ?? {}).every((s: unknown) => (s as DocumentData).reason === 'dispute')).map(d => d.id));
    let latest = grants.filter(g => g.status === 'active').reduce<Date | null>((end, g) => !end || g.to > end ? g.to : end, null);
    const recovered = grants.map(g => {
      if (g.status !== 'revoked' || !wonIntents.has(g.paymentIntentId)) return g;
      const period = stackExpiry(now, latest, g.plan === 'prepaid_month' ? {months: 1} : {years: 1});
      latest = period.to;
      return {...g, ...period, purchasedAt: new Date(Math.max(now.getTime(), (g.purchasedAt ?? g.from).getTime())), status: 'active' as const};
    });
    const summary = recomputeEntitlement({subscription: input.subscription, grants: recovered, quarantined: false, now});
    tx.set(ledgerRef(input.uid), {grants: grantsToDoc(recovered), updatedAt: ts(now)});
    tx.set(entitlementRef(input.uid), {...summaryFields(summary, now), subscription: input.subscription ? {...input.subscription, periodEnd: ts(input.subscription.periodEnd)} : null, quarantine: null, quarantined: false}, {merge: true});
    for (const risk of risks.docs) {
      tx.update(risk.ref, {resolved: true, resolvedAt: ts(now), resolution: 'fresh_dispute_won', resolvedBy: input.ownerUid});
      // Finalize even risk-before-receipt event IDs in the recovery transaction.
      // Original Stripe retries cannot undo this verified/audited resolution.
      for (const [id, signal] of Object.entries(risk.data().signals ?? {})) {
        const s = signal as DocumentData;
        markEvent(tx, id, s.eventType ?? 'risk.resolved', s.livemode ?? input.env.expectedLivemode, 'resolved_dispute_won');
      }
    }
    writeMirror(tx, input.uid, summary, now);
    tx.set(auditRef(), {action: 'clear_quarantine', uid: input.uid, note: input.note, verifiedSignals: signals, actorUid: input.ownerUid, actorEmailHash: emailHash(input.ownerEmail, input.env.emailHashPepper), at: ts(now)});
  });
  return {uid: input.uid};
}
export async function bumpRateLimit(uid: string, limit: number, now = new Date(), kind = 'runs', cost = 1): Promise<{ok: boolean; retryAfter: number}> {
  if (!Number.isInteger(cost) || cost < 1) throw new HttpError(400, 'invalid_cost', 'Invalid quota cost.');
  const ref = rateRef(kind, uid);
  return db().runTransaction(async tx => {
    const data = (await tx.get(ref)).data(), start = dateOf(data?.windowStart) ?? now, inWindow = now.getTime() - start.getTime() < 3600000, count = inWindow ? Number(data?.count ?? 0) : 0;
    if (count + cost > limit) return {ok: false, retryAfter: Math.max(1, Math.ceil((start.getTime() + 3600000 - now.getTime()) / 1000))};
    tx.set(ref, {windowStart: inWindow ? ts(start) : ts(now), count: count + cost, updatedAt: ts(now)}); return {ok: true, retryAfter: 0};
  });
}
export async function saveRun(input: {uid: string; config: unknown; seed: number; n: number; ttlDays: number; trialSeeds?: Uint32Array; now?: Date}): Promise<string> {
  const now = input.now ?? new Date(), runId = `r_${randomUUID().replace(/-/g, '').slice(0, 24)}`, batch = db().batch();
  batch.set(runRef(runId), {uid: input.uid, configJson: JSON.stringify(input.config), seed: input.seed, n: input.n, chunkSize: SEED_CHUNK, chunkCount: input.trialSeeds ? Math.ceil(input.n / SEED_CHUNK) : 0, createdAt: ts(now), expiresAt: ts(new Date(now.getTime() + input.ttlDays * 86400000))});
  if (input.trialSeeds?.length === input.n) for (let chunk = 0; chunk * SEED_CHUNK < input.n; chunk++) {
    const start = chunk * SEED_CHUNK, slice = input.trialSeeds.subarray(start, Math.min(input.n, start + SEED_CHUNK));
    batch.set(runChunkRef(runId, chunk), {start, count: slice.length, seeds: encodeSeeds(slice)});
  }
  await batch.commit(); return runId;
}
type RunRecord = {config: Record<string, unknown>; seed: number; n: number};
async function readRun(runId: string, uid: string, now: Date): Promise<{data: DocumentData; run: RunRecord}> {
  const snap = await runRef(runId).get(), data = snap.data();
  if (!data) throw new HttpError(404, 'run_not_found', 'This run is not available.');
  if (data.uid !== uid) throw new HttpError(403, 'run_forbidden', 'This run belongs to another account.');
  if ((dateOf(data.expiresAt)?.getTime() ?? 0) <= now.getTime()) throw new HttpError(410, 'run_expired', 'Run expired.');
  // Config includes AND/OR nested arrays, unsupported by Firestore values.
  // Persist as JSON; retain read compatibility for earlier object records.
  let config: unknown = data.config;
  if (typeof data.configJson === 'string') {
    try {config = JSON.parse(data.configJson);} catch {throw new HttpError(404, 'run_not_found', 'Invalid run config.');}
  }
  if (typeof data.seed !== 'number' || typeof data.n !== 'number' || typeof config !== 'object' || !config || Array.isArray(config)) throw new HttpError(404, 'run_not_found', 'Invalid run.');
  return {data, run: {config: config as Record<string, unknown>, seed: data.seed, n: data.n}};
}
export async function loadRun(id: string, uid: string, now = new Date()): Promise<RunRecord> { return (await readRun(id, uid, now)).run; }
export async function loadTrialSeed(id: string, uid: string, index: number, now = new Date()): Promise<RunRecord & {trialSeed: number | null}> {
  const {data, run} = await readRun(id, uid, now), chunkSize = Number(data.chunkSize ?? SEED_CHUNK);
  if (!Number.isInteger(index) || index < 0 || index >= run.n) throw new HttpError(400, 'invalid_trial', 'Invalid trial.');
  const snap = await runChunkRef(id, Math.floor(index / chunkSize)).get();
  if (!snap.exists) return {...run, trialSeed: null};
  const seeds = decodeSeeds(String(snap.data()?.seeds ?? '')), offset = index % chunkSize;
  return {...run, trialSeed: offset < seeds.length ? seeds[offset] : null};
}

export async function reserveCustomer(uid: string): Promise<{id: string; customerId: string | null; createdAt: number}> {
  const ref = col('customerCreations').doc(uid), id = randomUUID(), createdAt = Date.now();
  return db().runTransaction(async tx => {
    const [snap, primary] = await Promise.all([tx.get(ref), tx.get(customerRef(uid))]);
    if (snap.exists) return snap.data() as {id: string; customerId: string | null; createdAt: number};
    const next = {id, customerId: primary.data()?.customerId ?? null, createdAt};
    tx.set(ref, next); return next;
  });
}
export async function saveCustomer(uid: string, id: string, customerId: string): Promise<void> {
  // Binding is committed before marking creation complete; retry recovers either state.
  await claimCustomer(uid, customerId);
  await db().runTransaction(async tx => {
    const ref = col('customerCreations').doc(uid), snap = await tx.get(ref);
    if (snap.data()?.id !== id) throw new HttpError(409, 'customer_conflict', 'Customer reservation changed.');
    tx.update(ref, {customerId});
  });
}

export async function quarantineInvoiceReview(uid: string, objectId: string, reason: string, paid?: {amount: number; currency: string; subscriptionId: string; paymentIntentId: string}): Promise<void> {
  const now = new Date();
  await db().runTransaction(async tx => {
    const ent = await tx.get(entitlementRef(uid));
    quarantineAccount(tx, uid, ent.data(), {reason: `invoice_review:${reason}`, paymentIntentId: '', eventId: objectId}, now);
    tx.set(entitlementRef(uid), {billingReview: {objectId, reason, at: ts(now)}}, {merge: true});
    if (paid) tx.set(col('paidReviewReceipts').doc(objectId), {uid, objectId, ...paid, status: 'pending_review', reason, updatedAt: ts(now)}, {merge: true});
    tx.set(alerts().doc(`review:${objectId}`), {type: 'paid_object_review', uid, objectId, reason, createdAt: ts(now)});
  });
}

export async function checkoutReceiptExists(uid: string, sessionId: string): Promise<boolean> {
  const snap = await paymentRef(`prepaid:${sessionId}`).get();
  return snap.exists && snap.data()?.uid === uid;
}
