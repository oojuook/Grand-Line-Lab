import type Stripe from 'stripe';
import {PLANS, type PlanKey} from '../stripe-plans';
import {SetupError} from '../env';

// Runtime guard that the configured price IDs really are the advertised
// amounts/currencies/types. Prevents an environment mix-up from charging a
// customer and then refusing to grant access because the price does not match.
let verifiedKey = '';

export async function assertPriceCatalog(client: Stripe, env: {stripeSecretKey: string; priceMonthly: string; priceYearly: string; pricePrepaidMonth: string; pricePrepaidYear: string}): Promise<void> {
  const ids = [env.priceMonthly, env.priceYearly, env.pricePrepaidMonth, env.pricePrepaidYear];
  const key = [env.stripeSecretKey, ...ids].join('|');
  if (verifiedKey === key) return;
  for (const plan of Object.keys(PLANS) as PlanKey[]) {
    const config = PLANS[plan];
    const id = env[config.priceKey];
    if (!id) throw new SetupError('price_mismatch', `Missing price id for ${plan}.`);
    const price = await client.prices.retrieve(id);
    if (price.currency !== config.currency) throw new SetupError('price_mismatch', `Price ${id} is not in ${config.currency}.`);
    if (price.unit_amount !== config.amount) throw new SetupError('price_mismatch', `Price ${id} has the wrong unit amount.`);
    const recurringInterval = price.recurring?.interval;
    if (config.mode === 'subscription') {
      const expected = plan === 'monthly' ? 'month' : 'year';
      if (price.type !== 'recurring' || recurringInterval !== expected) throw new SetupError('price_mismatch', `Price ${id} must be a recurring ${expected} price.`);
      if (price.recurring?.interval_count !== 1) throw new SetupError('price_mismatch', `Price ${id} must recur every 1 ${expected}.`);
    } else if (price.type !== 'one_time') {
      throw new SetupError('price_mismatch', `Price ${id} must be a one-time price.`);
    }
  }
  verifiedKey = key;
}
