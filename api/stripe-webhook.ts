import type Stripe from 'stripe';
import {readServerEnv} from '../src/server/env';
import {PLANS, isPlanKey, sessionPaid, verifyPaidSession} from '../src/server/stripe-plans';
import {validateInvoice} from '../src/server/invoice';
import {HttpError, publicError, readRawBody, send, type ApiRequest, type ApiResponse} from '../src/server/lib/http';
import {stripeClient, verifyWebhookSignature} from '../src/server/lib/stripe';
import {confirmCheckout, addAlert, markIgnoredEvent, revokePayment, applySubscription, applyInvoicePaid, grantPrepaid, uidForCustomer, quarantineInvoiceReview} from '../src/server/lib/store';
export const config = {api: {bodyParser: false}};
const idOf = (v: string | {id?: string} | null | undefined): string => typeof v === 'string' ? v : v?.id ?? '';
type Env = ReturnType<typeof readServerEnv>;
async function mappedUid(customer: string): Promise<string> {
  const uid = customer ? await uidForCustomer(customer) : null;
  // Unknown ownership is never classified unrelated from missing metadata/mapping.
  if (!uid) throw new HttpError(503, 'binding_pending', 'Stripe customer ownership pending; retry.');
  return uid;
}
async function checkout(event: Stripe.Event, env: Env): Promise<string> {
  const client = stripeClient(env), object = event.data.object as Stripe.Checkout.Session;
  const fresh = await client.checkout.sessions.retrieve(object.id, {expand: ['line_items', 'payment_intent']});
  const customerId = idOf(fresh.customer), uid = await mappedUid(customerId);
  const plan = fresh.metadata?.plan;
  if (!isPlanKey(plan)) throw new HttpError(503, 'checkout_review', 'Unknown Checkout plan requires review.');
  if (!sessionPaid(fresh)) { await markIgnoredEvent(event.id, event.type, event.livemode, 'awaiting_payment'); return 'awaiting_payment'; }
  const verification = verifyPaidSession({session: fresh, plan, env, expectedLivemode: env.expectedLivemode});
  if (!verification.ok) {
    await quarantineInvoiceReview(uid, fresh.id, `checkout_${verification.reason}`);
    throw new HttpError(503, 'checkout_review', 'Paid checkout validation requires review.');
  }
  if (PLANS[plan].mode === 'payment') {
    if (plan !== 'prepaid_month' && plan !== 'prepaid_year') throw new HttpError(503, 'plan_review', 'Plan mismatch.');
    const paymentIntentId = idOf(fresh.payment_intent);
    if (!paymentIntentId) throw new HttpError(503, 'payment_pending', 'PaymentIntent graph pending.');
    const pi = await client.paymentIntents.retrieve(paymentIntentId, {expand: ['latest_charge']});
    if (idOf(pi.customer) !== customerId || pi.status !== 'succeeded' || pi.currency !== 'sgd' || pi.amount_received !== PLANS[plan].amount || pi.livemode !== env.expectedLivemode) throw new HttpError(503, 'payment_review', 'PaymentIntent validation failed.');
    // Fresh charge state closes the refund-before-webhook window.
    await observeChargeRisk(client, pi, env, uid);
    const result = await grantPrepaid({eventId: event.id, eventType: event.type, livemode: event.livemode, uid, plan, sessionId: fresh.id, paymentIntentId, customerId, env, eventAt: event.created});
    return result.blockedByRisk ? 'quarantined' : result.duplicate ? 'duplicate' : 'granted';
  }
  const result = await confirmCheckout({eventId: event.id, eventType: event.type, livemode: event.livemode, uid, customerId});
  return result.duplicate ? 'duplicate' : 'confirmed';
}
async function invoice(event: Stripe.Event, env: Env): Promise<string> {
  const client = stripeClient(env), object = event.data.object as Stripe.Invoice;
  const paid = await client.invoices.retrieve(object.id, {expand: ['payments.data.payment.payment_intent']});
  const subscriptionId = idOf(paid.parent?.subscription_details?.subscription);
  if (!subscriptionId) { await markIgnoredEvent(event.id, event.type, event.livemode, 'not_subscription_invoice'); return 'unrelated_invoice'; }
  const sub = await client.subscriptions.retrieve(subscriptionId, {expand: ['items.data.price']});
  const uid = await mappedUid(idOf(sub.customer));
  if (event.type === 'invoice.payment_failed') {
    await applySubscription({eventId: event.id, eventType: event.type, livemode: event.livemode, uid, subscription: sub, env, eventAt: event.created}); return 'payment_failed_synced';
  }
  if (paid.status !== 'paid' || paid.amount_remaining !== 0) throw new HttpError(503, 'invoice_pending', 'Invoice not fully paid yet.');
  const validation = validateInvoice(paid, sub, env);
  const reviewReceipt = {amount: paid.amount_paid, currency: paid.currency, subscriptionId: sub.id, paymentIntentId: idOf(paid.payments?.data?.[0]?.payment.payment_intent)};
  if (!validation.ok) { await quarantineInvoiceReview(uid, paid.id, validation.reason, reviewReceipt); throw new HttpError(503, 'invoice_review', 'Paid invoice requires operator review.'); }
  const successful = (paid.payments?.data ?? []).filter(p => p.status === 'paid' && p.payment.type === 'payment_intent');
  if (paid.payments?.has_more || successful.length !== 1) { await quarantineInvoiceReview(uid, paid.id, 'payment_graph', reviewReceipt); throw new HttpError(503, 'invoice_review', 'Unsupported invoice payment graph.'); }
  const paymentIntentId = idOf(successful[0].payment.payment_intent);
  if (!paymentIntentId) throw new HttpError(503, 'payment_pending', 'Invoice PaymentIntent pending.');
  const pi = await client.paymentIntents.retrieve(paymentIntentId, {expand: ['latest_charge']});
  if (idOf(pi.customer) !== idOf(sub.customer) || pi.status !== 'succeeded' || pi.currency !== 'sgd' || pi.amount_received !== paid.amount_paid || pi.livemode !== env.expectedLivemode) throw new HttpError(503, 'payment_review', 'Invoice PaymentIntent mismatch.');
  await observeChargeRisk(client, pi, env, uid);
  const result = await applyInvoicePaid({eventId: event.id, eventType: event.type, livemode: event.livemode, uid, subscription: sub, invoiceId: paid.id, paymentIntentId, amount: paid.amount_paid, currency: paid.currency, env, eventAt: event.created, validated: true, invoicePeriodEnd: validation.periodEnd});
  return result.duplicate ? 'duplicate' : 'recorded';
}
async function observeChargeRisk(client: Stripe, pi: Stripe.PaymentIntent, env: Env, uid: string) {
  if (!pi.latest_charge) throw new HttpError(503, 'charge_pending', 'Charge graph pending.');
  const charge = await client.charges.retrieve(idOf(pi.latest_charge));
  if (charge.amount_refunded > 0 || charge.disputed || charge.fraud_details?.stripe_report === 'fraudulent' || charge.fraud_details?.user_report === 'fraudulent') {
    const reason = charge.amount_refunded > 0 ? 'refund' : charge.disputed ? 'dispute' : 'fraud';
    await revokePayment({eventId: `observed_${charge.id}_${reason}_${charge.amount_refunded}`, eventType: `observed.${reason}`, livemode: env.expectedLivemode, uid, paymentIntentId: pi.id, sourceId: charge.id, reason, fullRefund: charge.refunded && charge.amount_refunded >= charge.amount}).catch(error => { if (!(error instanceof HttpError) || error.code !== 'risk_pending') throw error; });
  }
}
async function risk(event: Stripe.Event, env: Env): Promise<string> {
  const client = stripeClient(env), object = event.data.object as unknown as {id: string; charge?: string; payment_intent?: string};
  const chargeId = event.type === 'charge.refunded' ? object.id : idOf(object.charge);
  let piId = idOf(object.payment_intent);
  if (chargeId) piId = idOf((await client.charges.retrieve(chargeId)).payment_intent);
  if (!piId) throw new HttpError(503, 'risk_graph_pending', 'Risk PaymentIntent graph unresolved.');
  const pi = await client.paymentIntents.retrieve(piId, {expand: ['latest_charge']});
  if (pi.livemode !== env.expectedLivemode) throw new HttpError(503, 'risk_mode_mismatch', 'Risk environment mismatch.');
  const charge = await client.charges.retrieve(chargeId || idOf(pi.latest_charge));
  const uid = await uidForCustomer(idOf(pi.customer));
  const reason = event.type === 'charge.refunded' ? 'refund' : event.type === 'charge.dispute.created' ? 'dispute' : 'fraud';
  // Persist unknown binding risk, never terminally drop after N retries.
  await revokePayment({eventId: event.id, eventType: event.type, livemode: event.livemode, paymentIntentId: piId, uid: uid ?? undefined, sourceId: object.id, reason, fullRefund: reason !== 'refund' || (charge.refunded && charge.amount_refunded >= charge.amount), eventAt: event.created});
  return 'risk_quarantined';
}
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    if ((req.method ?? 'GET').toUpperCase() !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use POST.');
    const env = readServerEnv(), raw = await readRawBody(req);
    const signature = typeof req.headers['stripe-signature'] === 'string' ? req.headers['stripe-signature'] : undefined;
    const event = verifyWebhookSignature(raw, signature, env.stripeWebhookSecret, stripeClient(env));
    if (event.livemode !== env.expectedLivemode) {
      await addAlert('webhook_livemode_mismatch', 'Wrong environment webhook rejected.', {eventId: event.id}, `mode:${event.id}`);
      throw new HttpError(400, 'livemode_mismatch', 'Webhook environment mismatch.');
    }
    let outcome = 'ignored';
    switch (event.type) {
      case 'checkout.session.completed': case 'checkout.session.async_payment_succeeded': outcome = await checkout(event, env); break;
      case 'checkout.session.async_payment_failed': case 'checkout.session.expired':
        // No fulfillment. Checkout lock is released only after fresh status inspection.
        await markIgnoredEvent(event.id, event.type, event.livemode, 'checkout_not_paid'); break;
      case 'invoice.paid': case 'invoice.payment_succeeded': case 'invoice.payment_failed': outcome = await invoice(event, env); break;
      case 'customer.subscription.created': case 'customer.subscription.updated': case 'customer.subscription.deleted': {
        const object = event.data.object as Stripe.Subscription;
        // Retrieval failures never fall back to stale event payloads.
        const fresh = await stripeClient(env).subscriptions.retrieve(object.id, {expand: ['items.data.price']});
        const uid = await mappedUid(idOf(fresh.customer));
        await applySubscription({eventId: event.id, eventType: event.type, livemode: event.livemode, uid, subscription: fresh, env, eventAt: event.created}); outcome = 'synced'; break;
      }
      case 'charge.refunded': case 'charge.dispute.created': case 'radar.early_fraud_warning.created': outcome = await risk(event, env); break;
      default: await markIgnoredEvent(event.id, event.type, event.livemode, 'unhandled_type');
    }
    send(res, 200, {received: true, outcome});
  } catch (error) { const {status, body} = publicError(error); send(res, status, body); }
}
