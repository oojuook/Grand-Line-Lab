import type Stripe from 'stripe';
import type {ServerEnv} from './env';
import {PLANS, planForPriceId} from './stripe-plans';

// Supported policy: one full recurring period, SGD, quantity 1, no discounts,
// trials, credits, prorations, tax or partial payments. Unsupported paid invoices
// are pending owner review, not silently marked unpaid/ignored.
export function validateInvoice(invoice: Stripe.Invoice, subscription: Stripe.Subscription, env: ServerEnv): {ok: boolean; periodEnd: number; reason: string} {
  const fail = (reason: string) => ({ok: false, periodEnd: 0, reason});
  if (invoice.status !== 'paid' || invoice.amount_remaining !== 0) return fail('unpaid');
  if (invoice.livemode !== env.expectedLivemode || subscription.livemode !== env.expectedLivemode) return fail('mode');
  if (invoice.customer !== subscription.customer || invoice.parent?.subscription_details?.subscription !== subscription.id) return fail('graph');
  const items = subscription.items.data;
  const plan = items.length === 1 ? planForPriceId(env, items[0].price.id) : null;
  if (plan !== 'monthly' && plan !== 'yearly') return fail('price');
  if (items[0].quantity !== 1 || !['active', 'canceled', 'past_due', 'unpaid'].includes(subscription.status) || subscription.trial_start || subscription.trial_end) return fail('subscription');
  if (invoice.currency !== 'sgd' || invoice.amount_paid !== PLANS[plan].amount || invoice.amount_due !== PLANS[plan].amount || invoice.total !== PLANS[plan].amount) return fail('amount_currency');
  if (invoice.discounts?.length || invoice.total_discount_amounts?.some(d => d.amount !== 0) || invoice.starting_balance !== 0 || invoice.ending_balance !== 0) return fail('discount_credit');
  if (!['subscription_create', 'subscription_cycle'].includes(invoice.billing_reason ?? '')) return fail('proration_policy');
  if (invoice.lines.has_more || invoice.lines.data.length !== 1) return fail('lines');
  const line = invoice.lines.data[0];
  if (line.pricing?.price_details?.price !== items[0].price.id || line.quantity !== 1 || line.currency !== 'sgd' || line.amount !== PLANS[plan].amount || line.parent?.subscription_item_details?.proration) return fail('line_price');
  const start = line.period.start, end = line.period.end;
  if (!start || end <= start || end > items[0].current_period_end) return fail('period');
  return {ok: true, periodEnd: end, reason: 'full_period'};
}
