import {authenticate} from '../src/server/lib/auth';
import {readServerEnv} from '../src/server/env';
import {addAlert, bumpRateLimit, customerForUid, getEntitlementView} from '../src/server/lib/store';
import {HttpError, publicError, readJsonBody, requireMethod, requireOrigin, send, type ApiRequest, type ApiResponse} from '../src/server/lib/http';
import {stripeClient} from '../src/server/lib/stripe';

// Customer Portal for self-service cancellation/payment method updates. The
// customer is always resolved server-side from the authenticated UID.
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    requireMethod(req, 'POST');
    const env = readServerEnv();
    requireOrigin(req, env.appOrigin);
    const user = await authenticate(req);
    await readJsonBody(req);
    const budget = await bumpRateLimit(user.uid, 20, new Date(), 'portal');
    if (!budget.ok) throw new HttpError(429, 'rate_limited', 'Too many billing portal requests. Try again later.', {retryAfter: budget.retryAfter});
    const {view} = await getEntitlementView(user.uid, user.email, env);
    const customer = await customerForUid(user.uid);
    if (!customer) throw new HttpError(404, 'no_customer', 'No Stripe customer exists for this account.');
    if (view.quarantined) {
      // Allow portal access so a quarantined customer can cancel/update payment.
      await addAlert('portal_quarantined', 'Quarantined account opened the billing portal.', {uid: user.uid}, `portal:${user.uid}:${new Date().toISOString().slice(0, 10)}`);
    }
    const client = stripeClient(env);
    const configuration = await client.billingPortal.configurations.retrieve(env.portalConfigurationId);
    if (!configuration.active || !configuration.features.subscription_cancel.enabled || !configuration.features.payment_method_update.enabled || configuration.features.subscription_update.enabled || configuration.features.subscription_cancel.proration_behavior !== 'none' || configuration.features.subscription_cancel.mode !== 'at_period_end') {
      throw new HttpError(503, 'portal_configuration_review', 'Portal must allow cancellation at period end/payment updates only, without plan switches or prorations.');
    }
    const session = await client.billingPortal.sessions.create({
      customer,
      return_url: `${env.appOrigin}/?portal=return`,
      configuration: env.portalConfigurationId,
    });
    send(res, 200, {url: session.url});
  } catch (error) {
    const {status, body} = publicError(error);
    send(res, status, body);
  }
}
