import type Stripe from 'stripe';
import {clearQuarantineByPayment, recoveryContext} from './lib/store';
import {HttpError} from './lib/http';
import {validateInvoice} from './invoice';
import {periodEndFromSubscription, planForPriceId} from './stripe-plans';
import type {ServerEnv} from './env';
import type {SubscriptionState} from './entitlement';
const idOf = (v: string | {id: string} | null) => typeof v === 'string' ? v : v?.id ?? '';
// Conservative validated policy: only disputes WON can be cleared here. Refunds,
// fraud warnings and unsupported invoice policies require explicit operator work;
// a note or boolean alone is not proof of restored paid status.
export async function recoverBilling(client: Stripe, input: {paymentIntentId: string; ownerUid: string; ownerEmail: string; env: ServerEnv; note: string}) {
  const context = await recoveryContext(input.paymentIntentId), verifiedSignals: string[] = [];
  if (context.billingReview) throw new HttpError(409, 'manual_invoice_policy', 'Unsupported invoice requires operator reconciliation, not dispute recovery.');
  const customer = await import('./lib/store').then(m => m.customerForUid(context.uid));
  if (!customer) throw new HttpError(503, 'binding_pending', 'Customer binding missing.');
  for (const record of context.risks) for (const [eventId, signal] of Object.entries(record.signals ?? {})) {
    if (signal.reason !== 'dispute') throw new HttpError(409, 'manual_risk_policy', 'Refund/fraud risk requires operator reconciliation; this route only clears won disputes.');
    let dispute: Stripe.Dispute;
    if (String(signal.sourceId).startsWith('dp_')) dispute = await client.disputes.retrieve(signal.sourceId);
    else {
      const found = await client.disputes.list({charge: signal.sourceId, limit: 100});
      if (found.has_more || found.data.length !== 1) throw new HttpError(409, 'dispute_unresolved', 'Dispute graph ambiguous.');
      dispute = found.data[0];
    }
    const pi = await client.paymentIntents.retrieve(record.id, {expand: ['latest_charge']});
    const charge = await client.charges.retrieve(idOf(pi.latest_charge));
    if (dispute.status !== 'won' || idOf(pi.customer) !== customer || idOf(dispute.payment_intent) !== pi.id || pi.status !== 'succeeded' || charge.amount_refunded !== 0 || charge.fraud_details?.stripe_report === 'fraudulent' || charge.fraud_details?.user_report === 'fraudulent' || pi.livemode !== input.env.expectedLivemode || dispute.livemode !== input.env.expectedLivemode) throw new HttpError(409, 'dispute_unresolved', 'Fresh Stripe state does not confirm resolved, retained payment.');
    verifiedSignals.push(eventId);
  }
  let subscription: SubscriptionState | null = null;
  if (context.subscriptionId) {
    const sub = await client.subscriptions.retrieve(context.subscriptionId, {expand: ['items.data.price']});
    if (sub.status === 'active') {
      const latest = idOf(sub.latest_invoice);
      if (!latest) throw new HttpError(409, 'invoice_unverified', 'Subscription latest invoice missing.');
      if (idOf(sub.customer) !== customer) throw new HttpError(409, 'binding_conflict', 'Subscription Customer differs from account.');
      const invoice = await client.invoices.retrieve(latest, {expand: ['payments.data.payment.payment_intent']}), validation = validateInvoice(invoice, sub, input.env);
      const payments = (invoice.payments?.data ?? []).filter(p => p.status === 'paid' && p.payment.type === 'payment_intent');
      if (payments.length !== 1 || invoice.payments?.has_more) throw new HttpError(409, 'invoice_unverified', 'Current invoice payment graph unverified.');
      const currentPi = await client.paymentIntents.retrieve(idOf(payments[0].payment.payment_intent ?? null), {expand: ['latest_charge']});
      const currentCharge = await client.charges.retrieve(idOf(currentPi.latest_charge));
      if (idOf(currentPi.customer) !== customer || currentPi.status !== 'succeeded' || currentPi.amount_received !== invoice.amount_paid || currentPi.livemode !== input.env.expectedLivemode || currentCharge.amount_refunded !== 0 || currentCharge.fraud_details?.stripe_report === 'fraudulent' || currentCharge.fraud_details?.user_report === 'fraudulent' || (currentCharge.disputed && !context.risks.some(r => r.id === currentPi.id))) throw new HttpError(409, 'invoice_unverified', 'Current invoice retained payment unverified.');
      const end = periodEndFromSubscription(sub), plan = planForPriceId(input.env, sub.items.data[0]?.price.id ?? '');
      if (!validation.ok || !end || (plan !== 'monthly' && plan !== 'yearly')) throw new HttpError(409, 'invoice_unverified', 'Current paid subscription state not verified.');
      subscription = {id: sub.id, status: sub.status, priceId: sub.items.data[0].price.id, plan, periodEnd: new Date(Math.min(end.getTime(), validation.periodEnd * 1000)), livemode: sub.livemode};
    } else if (!['canceled', 'incomplete_expired'].includes(sub.status)) throw new HttpError(409, 'subscription_unresolved', 'Subscription billing still pending.');
  }
  return clearQuarantineByPayment({...input, uid: context.uid, verifiedSignals, subscription});
}
