import {authenticate} from '../src/server/lib/auth';
import {readServerEnv} from '../src/server/env';
import {bumpRateLimit} from '../src/server/lib/store';
import {publicError, readJsonBody, requireMethod, requireOrigin, send, HttpError, type ApiRequest, type ApiResponse} from '../src/server/lib/http';
import {isPlanKey} from '../src/server/stripe-plans';
import {stripeClient} from '../src/server/lib/stripe';
import {assertPriceCatalog} from '../src/server/lib/prices';
import {startCheckout} from '../src/server/checkout';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    requireMethod(req, 'POST');
    const env = readServerEnv();
    requireOrigin(req, env.appOrigin);
    const user = await authenticate(req), body = await readJsonBody(req);
    if (!isPlanKey(body.plan)) throw new HttpError(400, 'invalid_plan', 'Choose a valid plan.');
    // Arbitrary requestId/uid/email/price fields are deliberately ignored.
    const budget = await bumpRateLimit(user.uid, 20, new Date(), 'checkout');
    if (!budget.ok) throw new HttpError(429, 'rate_limited', 'Too many checkout attempts.', {retryAfter: budget.retryAfter});
    const client = stripeClient(env);
    await assertPriceCatalog(client, env);
    send(res, 200, {url: await startCheckout(client, env, user, body.plan)});
  } catch (error) { const {status, body} = publicError(error); send(res, status, body); }
}
