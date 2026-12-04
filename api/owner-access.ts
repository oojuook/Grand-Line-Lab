import {authenticate} from '../src/server/lib/auth';
import {readServerEnv} from '../src/server/env';
import {changeFreeEmail} from '../src/server/owner';
import {normalizeEmail} from '../src/server/allowlist';
import {listFreeEmailAccess, setFreeEmailAccess} from '../src/server/lib/store';
import {recoverBilling} from '../src/server/recovery';
import {stripeClient} from '../src/server/lib/stripe';
import {HttpError, publicError, readJsonBody, requireMethod, requireOrigin, send, type ApiRequest, type ApiResponse} from '../src/server/lib/http';

// Owner-only free-email management and audited billing remediation. Authorisation
// is re-derived from the verified Google token e-mail and the server-side
// OWNER_EMAIL; the request body can only name a target email or payment intent.
// An arbitrary `master` claim never reaches this route.
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    const env = readServerEnv();
    const method = (req.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use GET or POST.');
    const user = await authenticate(req);
    if (normalizeEmail(user.email) !== normalizeEmail(env.ownerEmail)) throw new HttpError(403, 'owner_only', 'Only the configured owner account can manage free access.');
    if (method === 'GET') {
      send(res, 200, {entries: await listFreeEmailAccess()});
      return;
    }
    requireOrigin(req, env.appOrigin);
    const body = await readJsonBody(req);
    const action = body.action;
    if (action === 'recover') {
      const paymentIntentId = typeof body.paymentIntentId === 'string' ? body.paymentIntentId : '';
      const note = typeof body.note === 'string' ? body.note.slice(0, 500) : '';
      if (!/^pi_[A-Za-z0-9_]{3,}$/.test(paymentIntentId)) throw new HttpError(400, 'invalid_payment_intent', 'Enter a valid PaymentIntent id.');
      if (!note.trim()) throw new HttpError(400, 'note_required', 'Record why the quarantine is being cleared.');
      const {uid} = await recoverBilling(stripeClient(env), {paymentIntentId, ownerUid: user.uid, ownerEmail: user.email, env, note: note.trim()});
      send(res, 200, {uid, cleared: true});
      return;
    }
    if (action !== 'grant' && action !== 'revoke') throw new HttpError(400, 'invalid_action', 'Choose grant, revoke or recover.');
    const email = typeof body.email === 'string' ? body.email : '';
    const target = changeFreeEmail(action, email);
    if (!target.ok) throw new HttpError(400, target.code, target.message);
    if (normalizeEmail(target.email) === normalizeEmail(env.ownerEmail)) {
      throw new HttpError(400, 'owner_self_grant', 'The owner account already has permanent access.');
    }
    const {hash} = await setFreeEmailAccess({action, targetEmail: target.email, ownerEmail: user.email, ownerUid: user.uid, env});
    send(res, 200, {emailHash: hash});
  } catch (error) {
    const {status, body} = publicError(error);
    send(res, status, body);
  }
}
