import {authenticate} from '../src/server/lib/auth';
import {readServerEnv} from '../src/server/env';
import {bumpRateLimit, getEntitlementView, loadTrialSeed} from '../src/server/lib/store';
import {HttpError, publicError, readJsonBody, requireMethod, requireOrigin, send, type ApiRequest, type ApiResponse} from '../src/server/lib/http';
import {goalTurn, type Config} from '../src/engine';
import {trialFromSeed} from '../src/server/engine-run';

// Deterministic detailed replay, paid only. The run seed and per-trial RNG states
// stay server-side; one trial is returned per request. Loading a trial is O(1):
// a single stored chunk read, no re-simulation loop.
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    requireMethod(req, 'POST');
    const env = readServerEnv();
    requireOrigin(req, env.appOrigin);
    const user = await authenticate(req);
    const {view} = await getEntitlementView(user.uid, user.email, env);
    if (!view.active) throw new HttpError(402, 'payment_required', 'An active subscription or prepaid access is required.');
    const body = await readJsonBody(req);
    const runId = typeof body.runId === 'string' ? body.runId : '';
    if (!/^r_[a-f0-9]{24}$/.test(runId)) throw new HttpError(400, 'invalid_run', 'A valid run id is required.');
    const trial = Number(body.trial);
    const maxTurns = Number(body.maxTurns);
    if (!Number.isInteger(trial) || trial < 1) throw new HttpError(400, 'invalid_trial', 'Choose a trial number within this run.');
    if (!Number.isInteger(maxTurns)) throw new HttpError(400, 'invalid_turns', 'Choose a replay turn limit.');

    const quota = await bumpRateLimit(user.uid, env.runsPerHour * 8, new Date(), 'replay', 1);
    if (!quota.ok) throw new HttpError(429, 'rate_limited', 'Too many replay requests. Try again later.', {retryAfter: quota.retryAfter});

    const run = await loadTrialSeed(runId, user.uid, trial - 1);
    const config = run.config as unknown as Config;
    if (trial > run.n) throw new HttpError(400, 'invalid_trial', 'Choose a trial number within this run.');
    const floor = goalTurn(config);
    if (maxTurns < floor || maxTurns > 6) throw new HttpError(400, 'invalid_turns', 'Replay must include the checkpoint and stop by own turn 6.');
    if (run.trialSeed === null) throw new HttpError(410, 'replay_unavailable', 'This trial replay is no longer stored. Run the simulation again.');
    send(res, 200, {trial: trialFromSeed(config, run.trialSeed, maxTurns)});
  } catch (error) {
    const {status, body} = publicError(error);
    send(res, status, body);
  }
}
