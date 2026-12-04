import type Stripe from 'stripe';
import {createHash} from 'node:crypto';
import type {ServerEnv} from './env';
import {PLANS, priceIdForPlan, type PlanKey} from './stripe-plans';
import {addAlert, claimCustomer, checkoutReceiptExists, customerForUid, releaseCheckout, reserveCheckout, saveCheckoutSession} from './lib/store';
import {HttpError} from './lib/http';

export async function startCheckout(client: Stripe, env: ServerEnv, user: {uid: string; email: string}, plan: PlanKey): Promise<string> {
  let customer = await customerForUid(user.uid);
  if (!customer) {
    // Durable creation identity and frozen parameters BEFORE contacting Stripe.
    // The UID Customer reservation survives Stripe's 24-hour idempotency retention.
    customer = await ensureCustomer(client, env, user.uid);
  }
  // Customer ID is bound both ways before any Checkout can accept money.
  await claimCustomer(user.uid, customer);
  const attempt = await reserveCheckout(user.uid, plan, id => {
    const mode = PLANS[plan].mode;
    const suffix = Array.from(createHash('sha256').update(id).digest().subarray(0, 8), b => String.fromCharCode(97 + b % 26)).join('');
    return {mode, customer, line_items: [{price: priceIdForPlan(env, plan), quantity: 1}], success_url: `${env.appOrigin}/?checkout=success`, cancel_url: `${env.appOrigin}/?checkout=cancelled`, expires_at: Math.floor(Date.now() / 1000) + 3600, client_reference_id: user.uid, metadata: {plan, checkoutAttempt: id}, allow_promotion_codes: false, managed_payments: {enabled: false}, integration_identifier: `grand_line_lab_${plan}_${suffix}`, ...(mode === 'subscription' ? {subscription_data: {metadata: {checkoutAttempt: id}}} : {payment_intent_data: {metadata: {checkoutAttempt: id}}})};
  });
  let session: Stripe.Checkout.Session | null = null;
  if (attempt.sessionId) session = await client.checkout.sessions.retrieve(attempt.sessionId);
  else {
    // Recover API success / lost database acknowledgement without creating again.
    // Scan all pages: an arbitrary list limit must never hide an existing payment.
    for await (const item of client.checkout.sessions.list({customer, limit: 100})) {
      if (item.metadata?.checkoutAttempt === attempt.id) { session = item; break; }
    }
  }
  if (session) {
    if (session.customer !== customer || session.livemode !== env.expectedLivemode) throw new HttpError(503, 'checkout_conflict', 'Checkout binding mismatch.');
    if (session.status === 'expired') { await releaseCheckout(user.uid, attempt.id); return startCheckout(client, env, user, plan); }
    if (session.status === 'complete') {
      if (session.payment_status === 'unpaid') throw new HttpError(409, 'payment_pending', 'Existing asynchronous payment is still pending.');
      if (session.payment_status !== 'paid') {
        // Preserve the lock for operator reconciliation. Free/zero-payment
        // Checkout is outside this catalog and must not trigger a new charge.
        await saveCheckoutSession(user.uid, attempt.id, session.id);
        await addAlert('checkout_payment_review', 'Completed Checkout has unexpected payment status; lock retained.', {uid: user.uid, sessionId: session.id, paymentStatus: session.payment_status}, `checkout-payment:${session.id}`);
        throw new HttpError(409, 'checkout_payment_review', 'Payment under review. Contact the owner; use Manage billing for an existing subscription.', {portal: true});
      }
      if (PLANS[attempt.plan].mode === 'subscription') {
        for await (const subscription of client.subscriptions.list({customer, status: 'all', limit: 100})) {
          if (!['canceled', 'incomplete_expired'].includes(subscription.status)) throw new HttpError(409, 'already_subscribed', 'Use Manage billing for the completed subscription.', {portal: true});
        }
        // A completed Checkout must expose a resolvable subscription before its
        // lock can be released: an incomplete object graph is not absence.
        const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
        if (!subscriptionId) throw new HttpError(503, 'subscription_pending', 'Completed subscription graph pending.');
        const fresh = await client.subscriptions.retrieve(subscriptionId);
        if (!['canceled', 'incomplete_expired'].includes(fresh.status)) throw new HttpError(409, 'already_subscribed', 'Use Manage billing.', {portal: true});
      } else if (!await checkoutReceiptExists(user.uid, session.id)) {
        throw new HttpError(409, 'fulfillment_pending', 'Previous paid checkout receipt is pending. Retry after webhook fulfillment.');
      }
      await releaseCheckout(user.uid, attempt.id);
      return startCheckout(client, env, user, plan);
    }
    if (attempt.plan !== plan) throw new HttpError(409, 'checkout_in_progress', 'Existing checkout uses a different plan; finish it or wait for expiry.');
    await saveCheckoutSession(user.uid, attempt.id, session.id);
    if (!session.url) throw new HttpError(503, 'checkout_pending', 'Checkout URL pending.');
    return session.url;
  }
  // An incomplete async API call is safe to replay with the exact frozen parameters.
  // At expiry, complete list recovery above proves there is no still-active session.
  if (Number(attempt.params.expires_at) <= Math.floor(Date.now() / 1000)) {
    await releaseCheckout(user.uid, attempt.id); return startCheckout(client, env, user, plan);
  }
  if (attempt.plan !== plan) throw new HttpError(409, 'checkout_in_progress', 'Different plan checkout is in progress.');
  if (PLANS[plan].mode === 'subscription') {
    for await (const subscription of client.subscriptions.list({customer, status: 'all', limit: 100})) {
      if (!['canceled', 'incomplete_expired'].includes(subscription.status)) {
        // Keep the UID lock until the customer explicitly manages the subscription.
        throw new HttpError(409, 'already_subscribed', 'An active or pending subscription exists. Use Manage billing.', {portal: true});
      }
    }
  }
  session = await client.checkout.sessions.create(attempt.params, {idempotencyKey: `checkout:${env.livemodeLabel}:${attempt.id}`});
  if (session.customer !== customer || session.livemode !== env.expectedLivemode) throw new HttpError(503, 'checkout_conflict', 'Checkout binding mismatch.');
  await saveCheckoutSession(user.uid, attempt.id, session.id);
  if (!session.url) throw new HttpError(503, 'checkout_pending', 'Checkout URL pending.');
  return session.url;
}

import {reserveCustomer, saveCustomer} from './lib/store';
async function ensureCustomer(client: Stripe, env: ServerEnv, uid: string): Promise<string> {
  const reservation = await reserveCustomer(uid);
  if (reservation.customerId) return reservation.customerId;
  // No mutable email in retry parameters. Do not use Customer aliases.
  // Recover using first-class Customer list + server-generated reservation token.
  for await (const customer of client.customers.list({limit: 100})) {
    if (customer.metadata?.binding === reservation.id) {
      await saveCustomer(uid, reservation.id, customer.id); return customer.id;
    }
  }
  // Stripe idempotency retention is finite. After 23h, ambiguity requires operator
  // reconciliation rather than creating a second Customer from a stale request.
  if (Date.now() - reservation.createdAt > 23 * 3600000) throw new HttpError(503, 'customer_reconciliation', 'Customer creation needs operator reconciliation.');
  const customer = await client.customers.create({metadata: {binding: reservation.id}}, {idempotencyKey: `customer:${env.livemodeLabel}:${reservation.id}`});
  if (customer.livemode !== env.expectedLivemode) throw new HttpError(503, 'customer_mode_mismatch', 'Customer environment mismatch.');
  await saveCustomer(uid, reservation.id, customer.id);
  return customer.id;
}
