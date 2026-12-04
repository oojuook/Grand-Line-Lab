import {authenticate} from '../src/server/lib/auth';
import {readServerEnv} from '../src/server/env';
import {bumpRateLimit, getEntitlementView} from '../src/server/lib/store';
import {HttpError, publicError, requireMethod, send, type ApiRequest, type ApiResponse} from '../src/server/lib/http';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    requireMethod(req, 'GET');
    const env = readServerEnv();
    const user = await authenticate(req);
    const budget = await bumpRateLimit(user.uid, 120, new Date(), 'entitlement');
    if (!budget.ok) throw new HttpError(429, 'rate_limited', 'Too many entitlement checks. Try again later.', {retryAfter: budget.retryAfter});
    const {view} = await getEntitlementView(user.uid, user.email, env);
    send(res, 200, {
      active: view.active,
      plan: view.plan,
      source: view.source,
      expiresAt: view.expiresAt,
      owner: view.owner,
      quarantined: view.quarantined,
    });
  } catch (error) {
    const {status, body} = publicError(error);
    send(res, status, body);
  }
}
