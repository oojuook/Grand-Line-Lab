import {authenticate} from '../src/server/lib/auth';
import {readServerEnv} from '../src/server/env';
import {bumpRateLimit, getEntitlementView, saveRun} from '../src/server/lib/store';
import {HttpError, publicError, readJsonBody, requireMethod, requireOrigin, send, type ApiRequest, type ApiResponse} from '../src/server/lib/http';
import {configError, type Config} from '../src/engine';
import {simulate} from '../src/server/engine-run';
import {safeExactNatural} from '../src/server/exact';
import {configForRun} from '../src/server/seed';

// Server-owned Monte Carlo. The engine functions are not shipped to the browser
// and this route is the only place a paid run can be produced. Per-trial RNG
// states are stored server-side only (chunked) and never returned.
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    requireMethod(req, 'POST');
    const env = readServerEnv();
    requireOrigin(req, env.appOrigin);
    const user = await authenticate(req);
    const {view} = await getEntitlementView(user.uid, user.email, env);
    if (!view.active) throw new HttpError(402, 'payment_required', 'An active subscription or prepaid access is required.');

    const body = await readJsonBody(req);
    const config = body.config as Config | undefined;
    if (!config || typeof config !== 'object') throw new HttpError(400, 'invalid_config', 'A deck configuration is required.');
    const requested = Number(config.runs);
    if (!Number.isInteger(requested) || requested < 100) throw new HttpError(400, 'invalid_runs', 'Choose at least 100 simulations.');
    // Excess runs are rejected, never silently clamped: a user who asked for
    // 500,000 trials must know they did not get them.
    if (requested > env.maxRuns) throw new HttpError(400, 'runs_too_large', `This deployment allows at most ${env.maxRuns.toLocaleString()} simulations per run.`);
    const problem = configError({...config, runs: requested});
    if (problem) throw new HttpError(409, 'invalid_config', problem);

    // Quota is priced in thousands of trials, so one huge request cannot hide
    // behind the same budget as a 100-trial run.
    const cost = Math.ceil(requested / 1000);
    const quota = await bumpRateLimit(user.uid, env.runsPerHour, new Date(), 'runs', cost);
    if (!quota.ok) throw new HttpError(429, 'rate_limited', 'Hourly simulation budget exhausted. Try again later.', {retryAfter: quota.retryAfter});

    // The run seed is generated (or fixed) on the server; the browser cannot
    // choose it for a paid run.
    const publicConfig = structuredClone({...config, runs: requested});
    const used = configForRun(publicConfig, {uid: user.uid, secret: env.emailHashPepper});
    const result = simulate({...used, runs: requested, seed: used.seed});
    const exact = safeExactNatural({...used, runs: requested}).exact;
    const runId = await saveRun({
      uid: user.uid, config: {...used, runs: requested}, seed: used.seed, n: requested,
      ttlDays: env.runTtlDays, trialSeeds: result.trialSeeds,
    });
    send(res, 200, {
      runId,
      exact,
      result: {
        // Keep the public user seed/config accurate for stale detection and CSV.
        // The derived internal seed and per-trial RNG states are never returned.
        config: publicConfig,
        n: result.n,
        hits: result.hits,
        ready: result.ready,
        mulligans: result.mulligans,
        interval: result.interval,
        elapsed: result.elapsed,
      },
    });
  } catch (error) {
    const {status, body} = publicError(error);
    send(res, status, body);
  }
}
