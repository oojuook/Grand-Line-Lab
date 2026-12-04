// Server-only environment contract. Every secret is read here and never exposed
// to the browser, never prefixed VITE_, never logged. Missing or inconsistent
// configuration fails closed with a public-safe code.
export class SetupError extends Error {
  readonly publicCode: string;
  constructor(publicCode: string, message: string) {
    super(message);
    this.name = 'SetupError';
    this.publicCode = publicCode;
  }
}

export type ServerEnv = {
  serviceAccountJson: string;
  stripeSecretKey: string;
  stripeWebhookSecret: string;
  expectedLivemode: boolean;
  livemodeLabel: 'sandbox' | 'live';
  taxReviewed: boolean;
  appOrigin: string;
  ownerEmail: string;
  emailHashPepper: string;
  priceMonthly: string;
  priceYearly: string;
  pricePrepaidMonth: string;
  pricePrepaidYear: string;
  portalConfigurationId: string;
  maxRuns: number;
  runsPerHour: number;
  runTtlDays: number;
};

const required = (name: string): string => {
  const value = process.env[name]?.trim();
  if (!value) throw new SetupError('setup_incomplete', `Missing server configuration: ${name}.`);
  return value;
};

export function readServerEnv(): ServerEnv {
  const livemodeLabel = process.env.STRIPE_EXPECTED_LIVEMODE?.trim() || 'sandbox';
  if (livemodeLabel !== 'sandbox' && livemodeLabel !== 'live') {
    throw new SetupError('setup_incomplete', 'STRIPE_EXPECTED_LIVEMODE must be sandbox or live.');
  }
  const stripeSecretKey = required('STRIPE_SECRET_KEY');
  if (!/^[sr]k_(test|live)_\S+$/.test(stripeSecretKey)) throw new SetupError('key_mode_mismatch', 'Stripe server key must be a restricted or secret environment key.');
  const keyIsLive = /^[sr]k_live_/.test(stripeSecretKey);
  if (keyIsLive !== (livemodeLabel === 'live')) {
    throw new SetupError('key_mode_mismatch', 'Stripe key mode does not match STRIPE_EXPECTED_LIVEMODE.');
  }
  const taxReviewed = process.env.STRIPE_TAX_REVIEWED === 'true';
  if (keyIsLive && !taxReviewed) {
    throw new SetupError('tax_review_required', 'Live billing is blocked until tax settings and registrations are explicitly reviewed.');
  }
  const rawOrigin = required('APP_ORIGIN');
  let originUrl: URL;
  try { originUrl = new URL(rawOrigin); }
  catch { throw new SetupError('setup_incomplete', 'APP_ORIGIN must be a single https origin.'); }
  const appOrigin = rawOrigin.endsWith('/') ? rawOrigin.slice(0, -1) : rawOrigin;
  if (originUrl.protocol !== 'https:' || originUrl.username || originUrl.password || originUrl.search || originUrl.hash || (originUrl.pathname !== '' && originUrl.pathname !== '/') || appOrigin !== originUrl.origin) {
    throw new SetupError('setup_incomplete', 'APP_ORIGIN must be an exact https origin without credentials, query, hash or path.');
  }
  const ownerEmail = required('OWNER_EMAIL');
  const emailHashPepper = required('EMAIL_HASH_PEPPER');
  if (emailHashPepper.length < 32) throw new SetupError('setup_incomplete', 'EMAIL_HASH_PEPPER must be at least 32 characters.');
  if (ownerEmail.trim() !== ownerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
    throw new SetupError('setup_incomplete', 'OWNER_EMAIL must be an exact email address.');
  }
  const maxRuns = Number(process.env.SERVER_MAX_RUNS ?? '100000');
  const runsPerHour = Number(process.env.RUNS_PER_HOUR ?? '200');
  const runTtlDays = Number(process.env.RUN_TTL_DAYS ?? '7');
  if (!Number.isInteger(maxRuns) || maxRuns < 100 || maxRuns > 100000) throw new SetupError('setup_incomplete', 'SERVER_MAX_RUNS must be 100..100000.');
  if (!Number.isInteger(runsPerHour) || runsPerHour < 1 || runsPerHour > 10000) throw new SetupError('setup_incomplete', 'RUNS_PER_HOUR must be 1..10000.');
  if (!Number.isInteger(runTtlDays) || runTtlDays < 1 || runTtlDays > 90) throw new SetupError('setup_incomplete', 'RUN_TTL_DAYS must be 1..90.');
  return {
    serviceAccountJson: required('FIREBASE_SERVICE_ACCOUNT'),
    stripeSecretKey,
    stripeWebhookSecret: required('STRIPE_WEBHOOK_SECRET'),
    expectedLivemode: livemodeLabel === 'live',
    livemodeLabel,
    taxReviewed,
    appOrigin,
    ownerEmail,
    emailHashPepper,
    priceMonthly: required('STRIPE_PRICE_MONTHLY'),
    priceYearly: required('STRIPE_PRICE_YEARLY'),
    pricePrepaidMonth: required('STRIPE_PRICE_PREPAID_MONTH'),
    pricePrepaidYear: required('STRIPE_PRICE_PREPAID_YEAR'),
    portalConfigurationId: required('STRIPE_PORTAL_CONFIGURATION_ID'),
    maxRuns,
    runsPerHour,
    runTtlDays,
  };
}

// Public-safe setup status without touching secrets. Used by the entitlement
// endpoint so the static build can honestly show "setup incomplete".
export function setupStatus(): { configured: boolean; reason?: string } {
  try { readServerEnv(); return {configured: true}; }
  catch (error) { return {configured: false, reason: (error as SetupError).publicCode ?? 'setup_incomplete'}; }
}
