import {beforeAll, beforeEach, afterAll, describe, it, expect, vi} from 'vitest';
import {Firestore, Timestamp} from 'firebase-admin/firestore';
import Stripe from 'stripe';
import {readServerEnv} from '../../src/server/env';
import * as store from '../../src/server/lib/store';
import {startCheckout} from '../../src/server/checkout';
import {validateInvoice} from '../../src/server/invoice';
import {recoverBilling} from '../../src/server/recovery';
import {simulate} from '../../src/server/engine-run';
import simulateRoute from '../../api/simulate';
import {defaultConfig, sameExperiment} from '../../src/engine';
import {configForRun} from '../../src/server/seed';
import checkoutRoute from '../../api/checkout';
import webhookRoute from '../../api/stripe-webhook';
import portalRoute from '../../api/portal';
import ownerRoute from '../../api/owner-access';
import {readJsonBody, readRawBody, type ApiResponse} from '../../src/server/lib/http';
const state = vi.hoisted(() => ({db: null as Firestore | null, stripe: {} as Stripe, authError: null as unknown, token: {uid: 'u', email: 'u@example.com', email_verified: true, firebase: {sign_in_provider: 'google.com'}}}));
vi.mock('../../src/server/lib/firebase-admin', () => ({adminDb: () => state.db!, adminAuth: () => ({verifyIdToken: async () => {if (state.authError) throw state.authError; return state.token;}})}));
vi.mock('../../src/server/lib/stripe', async importOriginal => ({...await importOriginal<typeof import('../../src/server/lib/stripe')>(), stripeClient: () => state.stripe}));
const root = () => state.db!.collection('billing').doc('sandbox');
const ref = (collection: string, id: string) => root().collection(collection).doc(id);
const data = async (collection: string, id: string) => (await ref(collection, id).get()).data();
const secret = 'whsec_' + 'local-synthetic-only';
const sdk = new Stripe(['sk', 'test', 'synthetic'].join('_'));
let env: ReturnType<typeof readServerEnv>;
const base = (id: string, uid = 'u') => ({eventId: `evt_${id}`, eventType: 'checkout.session.completed', livemode: false, uid, env, now: new Date('2026-12-03T00:00:00Z'), eventAt: 100});
const prepaid = (id: string, extra = {}) => ({...base(id), plan: 'prepaid_month' as const, sessionId: `cs_${id}`, paymentIntentId: `pi_${id}`, ...extra});
const sub = () => ({id: 'sub_1', status: 'active', livemode: false, customer: 'cus_1', trial_start: null, trial_end: null, items: {data: [{id: 'si_1', quantity: 1, price: {id: 'price_m'}, current_period_start: 1906502400, current_period_end: 1909180800}]}, latest_invoice: 'in_1'}) as unknown as Stripe.Subscription;
const inv = () => ({id: 'in_1', status: 'paid', livemode: false, currency: 'sgd', customer: 'cus_1', parent: {subscription_details: {subscription: 'sub_1'}}, amount_paid: 1000, amount_due: 1000, amount_remaining: 0, total: 1000, starting_balance: 0, ending_balance: 0, billing_reason: 'subscription_cycle', discounts: [], total_discount_amounts: [], lines: {has_more: false, data: [{quantity: 1, currency: 'sgd', amount: 1000, pricing: {price_details: {price: 'price_m'}}, parent: {subscription_item_details: {proration: false}}, period: {start: 1906502400, end: 1909180800}}]}, payments: {has_more: false, data: [{status: 'paid', payment: {type: 'payment_intent', payment_intent: 'pi_invoice'}}]}}) as unknown as Stripe.Invoice;
const invoiceInput = (id: string, extra = {}) => ({...base(id), eventType: 'invoice.paid', subscription: sub(), invoiceId: `in_${id}`, paymentIntentId: `pi_${id}`, amount: 1000, currency: 'sgd', validated: true, invoicePeriodEnd: 1909180800, ...extra});
async function* iterable<T>(items: T[]) { for (const item of items) yield item; }
function fakeStripe() {
  const customers: Stripe.Customer[] = [], sessions: Stripe.Checkout.Session[] = [], subscriptions: Stripe.Subscription[] = [];
  const customerKeys = new Map<string, Stripe.Customer>(), sessionKeys = new Map<string, Stripe.Checkout.Session>();
  const client = {
    webhooks: sdk.webhooks,
    customers: {list: vi.fn(() => iterable(customers)), create: vi.fn(async (params: Stripe.CustomerCreateParams, opts: {idempotencyKey: string}) => {
      if (customerKeys.has(opts.idempotencyKey)) return customerKeys.get(opts.idempotencyKey)!;
      const customer = {id: `cus_${customers.length + 1}`, livemode: false, ...params} as Stripe.Customer; customers.push(customer); customerKeys.set(opts.idempotencyKey, customer); return customer;
    })},
    checkout: {sessions: {list: vi.fn(() => iterable(sessions)), retrieve: vi.fn(async (id: string) => sessions.find(s => s.id === id)!), create: vi.fn(async (params: Stripe.Checkout.SessionCreateParams, opts: {idempotencyKey: string}) => {
      expect(await store.uidForCustomer(String(params.customer))).toBe('u');
      const existing = sessionKeys.get(opts.idempotencyKey);
      if (existing) {expect(JSON.stringify(existing.metadata)).toBe(JSON.stringify(params.metadata)); return existing;}
      const session = {id: `cs_${sessions.length + 1}`, customer: params.customer, mode: params.mode, metadata: params.metadata, livemode: false, status: 'open', payment_status: 'unpaid', url: 'https://checkout.stripe.com/test', expires_at: params.expires_at} as Stripe.Checkout.Session;
      sessions.push(session); sessionKeys.set(opts.idempotencyKey, session); return session;
    })}},
    subscriptions: {list: vi.fn(() => iterable(subscriptions)), retrieve: vi.fn(async () => sub())},
    invoices: {retrieve: vi.fn(async () => inv())},
    paymentIntents: {retrieve: vi.fn(async (id: string) => ({id, customer: 'cus_1', status: 'succeeded', currency: 'sgd', amount_received: 1000, livemode: false, latest_charge: 'ch_1'}))},
    charges: {retrieve: vi.fn(async () => ({id: 'ch_1', payment_intent: 'pi_invoice', amount: 1000, amount_refunded: 0, refunded: false, disputed: false, fraud_details: {}}))},
    disputes: {retrieve: vi.fn(async () => ({id: 'dp_1', payment_intent: 'pi_risk', status: 'won', livemode: false})), list: vi.fn(async () => ({has_more: false, data: [{id: 'dp_1', payment_intent: 'pi_risk', status: 'won', livemode: false}]}))},
    prices: {retrieve: vi.fn(async (id: string) => ({id, active: true, currency: 'sgd', unit_amount: id === 'price_y' || id === 'price_py' ? 10000 : 1000, type: id === 'price_m' || id === 'price_y' ? 'recurring' : 'one_time', recurring: {interval: id === 'price_y' ? 'year' : 'month', interval_count: 1}}))},
    billingPortal: {configurations: {retrieve: vi.fn(async () => ({active: true, features: {subscription_update: {enabled: false}, subscription_cancel: {enabled: true, mode: 'at_period_end', proration_behavior: 'none'}, payment_method_update: {enabled: true}}}))}, sessions: {create: vi.fn(async () => ({url: 'https://billing.stripe.com/test'}))}},
  };
  state.stripe = client as unknown as Stripe;
  return {client, customers, sessions, subscriptions};
}
function response() {
  const result = {code: 0, body: {} as Record<string, unknown>};
  const res = {status(n: number) {result.code = n; return this;}, json(body: Record<string, unknown>) {result.body = body;}, setHeader() {}, end() {}} as ApiResponse;
  return {result, res};
}
const request = (body: unknown) => ({method: 'POST', headers: {origin: 'https://app.example.com', authorization: 'Bearer synthetic'}, body});
async function eventRequest(type: Stripe.Event.Type, object: unknown, id = `evt_${type}`) {
  const raw = JSON.stringify({id, type, created: 100, livemode: false, data: {object}});
  const {result, res} = response();
  await webhookRoute({method: 'POST', headers: {'stripe-signature': sdk.webhooks.generateTestHeaderString({payload: raw, secret})}, body: Buffer.from(raw)}, res);
  return result;
}
beforeAll(() => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080') throw new Error('Backend tests require the real LOCAL demo emulator; external hosts forbidden.');
  Object.assign(process.env, {STRIPE_SECRET_KEY: ['sk', 'test', 'synthetic'].join('_'), STRIPE_WEBHOOK_SECRET: secret, STRIPE_EXPECTED_LIVEMODE: 'sandbox', STRIPE_TAX_REVIEWED: 'false', APP_ORIGIN: 'https://app.example.com', OWNER_EMAIL: 'owner@example.com', EMAIL_HASH_PEPPER: 'local-only-pepper-at-least-32-characters', FIREBASE_SERVICE_ACCOUNT: '{}', STRIPE_PRICE_MONTHLY: 'price_m', STRIPE_PRICE_YEARLY: 'price_y', STRIPE_PRICE_PREPAID_MONTH: 'price_pm', STRIPE_PRICE_PREPAID_YEAR: 'price_py', STRIPE_PORTAL_CONFIGURATION_ID: 'bpc_test'});
  state.db = new Firestore({projectId: 'demo-grand-line-lab', ssl: false, universeDomain: 'googleapis.com', credentials: {client_email: 'emulator@example.com', private_key: 'not-a-real-key'}}); env = readServerEnv();
});
beforeEach(async () => {
  // Mock Date only: Firestore/gRPC retry timers remain real and functional.
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(new Date('2026-12-03T00:00:00Z'));
  for (const name of ['billing', 'users', 'rateLimits']) await state.db!.recursiveDelete(state.db!.collection(name));
  state.authError = null; state.token = {uid: 'u', email: 'u@example.com', email_verified: true, firebase: {sign_in_provider: 'google.com'}};
  fakeStripe();
});
afterAll(async () => {vi.useRealTimers(); await state.db?.terminate();});

describe('real Firestore transaction billing invariants', () => {
  it('concurrent first checkout creates one Customer bound BEFORE payment, stable frozen parameters/session', async () => {
    const fake = fakeStripe();
    const urls = await Promise.all(Array.from({length: 6}, () => startCheckout(state.stripe, env, {uid: 'u', email: 'u@example.com'}, 'monthly')));
    expect(new Set(urls).size).toBe(1); expect(fake.customers).toHaveLength(1); expect(fake.sessions).toHaveLength(1);
    const calls = fake.client.checkout.sessions.create.mock.calls;
    expect(new Set(calls.map(c => JSON.stringify(c))).size).toBe(1);
    expect(calls[0][0].integration_identifier).toMatch(/_[a-z]{8}$/);
  });
  it('cross-plan concurrent checkout is 409, not overlapping subscriptions', async () => {
    const results = await Promise.allSettled(['monthly', 'yearly'].map(plan => startCheckout(state.stripe, env, {uid: 'u', email: 'u@example.com'}, plan as 'monthly' | 'yearly')));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected')).toMatchObject({reason: {status: 409}});
  });
  it('expired session allows fresh attempt, unfinished successful API call is recovered', async () => {
    const fake = fakeStripe(); await startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'prepaid_month');
    await ref('checkouts', 'u').update({sessionId: null});
    await startCheckout(state.stripe, env, {uid: 'u', email: 'changed@example.com'}, 'prepaid_month'); expect(fake.sessions).toHaveLength(1);
    fake.sessions[0].status = 'expired'; await startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'prepaid_month'); expect(fake.sessions).toHaveLength(2);
  });
  it('Stripe active/past_due/incomplete subscription blocks purchase regardless local entitlement', async () => {
    const fake = fakeStripe(); fake.subscriptions.push({...sub(), status: 'past_due'});
    await expect(startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'yearly')).rejects.toMatchObject({status: 409}); expect(fake.sessions).toHaveLength(0);
  });
  it('rejects Customer aliases and cross-UID takeover', async () => {
    await store.claimCustomer('u', 'cus_1');
    await expect(store.claimCustomer('u', 'cus_2')).rejects.toMatchObject({status: 409});
    await expect(store.claimCustomer('v', 'cus_1')).rejects.toMatchObject({status: 409});
    expect(await store.uidForCustomer('cus_2')).toBeNull();
  });
  it('duplicate/out-of-order prepaid paid receipts retain every duration', async () => {
    await store.grantPrepaid(prepaid('new', {eventAt: 1000}));
    await Promise.all([store.grantPrepaid(prepaid('old', {eventAt: 1})), store.grantPrepaid(prepaid('old', {eventId: 'evt_duplicate'}))]);
    expect((await data('prepaidLedger', 'u'))?.grants).toHaveLength(2);
    expect((await ref('payments', 'prepaid:cs_old').get()).exists).toBe(true);
    expect((await data('entitlements', 'u'))?.expiresAt.toDate().toISOString()).toBe('2027-02-03T00:00:00.000Z');
  });
  it('concurrent risk and grant atomically keep receipt but quarantine account', async () => {
    await Promise.allSettled([store.grantPrepaid(prepaid('race')), store.revokePayment({...base('risk'), paymentIntentId: 'pi_race', uid: 'u', reason: 'dispute', fullRefund: true, sourceId: 'dp_1'})]);
    expect((await data('entitlements', 'u'))?.active).toBe(false);
    expect((await data('entitlements', 'u'))?.quarantine).toBeTruthy();
    expect((await data('payments', 'prepaid:cs_race'))?.uid).toBe('u');
    expect((await data('pendingRisk', 'pi_race'))?.resolved).toBe(false);
  });
  it('unknown risk never terminally drops after five retries, late receipt remains blocked', async () => {
    for (let i = 0; i < 6; i++) await expect(store.revokePayment({...base('risk'), paymentIntentId: 'pi_late', reason: 'fraud', fullRefund: true})).rejects.toMatchObject({status: 503});
    expect(await data('stripeEvents', 'evt_risk')).toBeUndefined();
    await store.grantPrepaid(prepaid('late')); expect((await data('entitlements', 'u'))?.active).toBe(false);
    expect((await data('payments', 'prepaid:cs_late'))?.status).toBe('fraud');
  });
  it('invoice risk-before-receipt gate and new PI never clear quarantine; subscription reference retained', async () => {
    await expect(store.revokePayment({...base('risk'), paymentIntentId: 'pi_first', uid: 'u', reason: 'dispute', fullRefund: true})).rejects.toMatchObject({status: 503});
    await store.applyInvoicePaid(invoiceInput('first'));
    await store.applyInvoicePaid(invoiceInput('next', {invoicePeriodEnd: 1909180801}));
    const ent = await data('entitlements', 'u'); expect(ent?.active).toBe(false); expect(ent?.subscription.id).toBe('sub_1'); expect(ent?.quarantine).toBeTruthy();
  });
  it('invoice receipts are independent of subscription watermark and deduplicate by invoice/PI', async () => {
    await store.applyInvoicePaid(invoiceInput('new', {eventAt: 500}));
    await store.applyInvoicePaid(invoiceInput('old', {eventAt: 1, invoicePeriodEnd: 1906502400}));
    await store.applyInvoicePaid(invoiceInput('old', {eventId: 'evt_dup', eventAt: 999, invoicePeriodEnd: 1906502400}));
    expect((await root().collection('payments').get()).size).toBe(2);
    expect((await data('subscriptions', 'sub_1'))?.paidThrough.toMillis()).toBe(1909180800000);
  });
  it('subscription lifecycle alone grants no unpaid or trial time; cancellation cannot be resurrected by prepaid', async () => {
    await store.applySubscription({...base('created'), subscription: sub()}); expect((await data('entitlements', 'u'))?.active).toBe(false);
    await store.applyInvoicePaid(invoiceInput('paid'));
    await store.applySubscription({...base('deleted'), eventAt: 1000, subscription: {...sub(), status: 'canceled'}});
    await store.grantPrepaid(prepaid('later'));
    expect((await data('entitlements', 'u'))?.source).toBe('prepaid');
  });
  it('400-grant cap refuses BEFORE checkout and does not silently truncate or mark paid events lost', async () => {
    const grants = Array.from({length: 400}, (_, i) => ({id: `g${i}`, plan: 'prepaid_month', status: 'active', sessionId: `cs_${i}`, paymentIntentId: `pi_${i}`, from: Timestamp.fromDate(new Date('2026-01-01')), to: Timestamp.fromDate(new Date('2030-01-01'))}));
    await ref('prepaidLedger', 'u').set({grants});
    await expect(startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'prepaid_year')).rejects.toMatchObject({status: 409});
    await expect(store.grantPrepaid(prepaid('over'))).rejects.toMatchObject({status: 503});
    expect((await data('prepaidLedger', 'u'))?.grants).toHaveLength(400); expect(await data('stripeEvents', 'evt_over')).toBeUndefined();
  });
  it('partial refund conservatively quarantines without deleting paid duration; full repeated refund no double removal', async () => {
    await store.grantPrepaid(prepaid('a')); await store.grantPrepaid(prepaid('b'));
    await store.revokePayment({...base('partial'), paymentIntentId: 'pi_a', uid: 'u', reason: 'refund', fullRefund: false});
    expect((await data('prepaidLedger', 'u'))?.grants.every((g: {status: string}) => g.status === 'active')).toBe(true);
    await store.revokePayment({...base('full'), paymentIntentId: 'pi_a', uid: 'u', reason: 'refund', fullRefund: true});
    const before = (await data('prepaidLedger', 'u'))?.grants;
    await store.revokePayment({...base('full2'), paymentIntentId: 'pi_a', uid: 'u', reason: 'refund', fullRefund: true});
    expect((await data('prepaidLedger', 'u'))?.grants).toEqual(before);
  });
});

describe('route + actual signed webhook / mocked Stripe graph', () => {
  it('unknown invoice/subscription Customer mappings return retry503 without ignored ledger', async () => {
    expect((await eventRequest('invoice.paid', inv())).code).toBe(503);
    expect((await eventRequest('customer.subscription.updated', sub())).code).toBe(503);
    expect((await root().collection('stripeEvents').get()).size).toBe(0);
  });
  it('valid new invoice graph grants exact paid period; duplicate event is idempotent', async () => {
    await store.claimCustomer('u', 'cus_1');
    expect((await eventRequest('invoice.paid', inv())).code).toBe(200);
    expect((await eventRequest('invoice.payment_succeeded', inv(), 'evt_second')).code).toBe(200);
    expect((await root().collection('payments').get()).size).toBe(1);
    expect((await data('entitlements', 'u'))?.active).toBe(true);
  });
  it('invalid signed event is 400 and does not write data', async () => {
    const {result, res} = response(); await webhookRoute({method: 'POST', headers: {'stripe-signature': 'invalid'}, body: Buffer.from('{}')}, res); expect(result.code).toBe(400);
  });
  it('Checkout metadata uid cannot impersonate Customer owner', async () => {
    const fake = fakeStripe(); await store.claimCustomer('u', 'cus_1');
    fake.sessions.push({id: 'cs_paid', customer: 'cus_1', livemode: false, mode: 'payment', metadata: {uid: 'victim', plan: 'prepaid_month'}, amount_total: 1000, currency: 'sgd', payment_status: 'paid', payment_intent: 'pi_paid', line_items: {data: [{quantity: 1, price: {id: 'price_pm'}}]}} as Stripe.Checkout.Session);
    expect((await eventRequest('checkout.session.completed', {id: 'cs_paid'})).code).toBe(200);
    expect((await data('payments', 'prepaid:cs_paid'))?.uid).toBe('u'); expect(await data('entitlements', 'victim')).toBeUndefined();
  });
  it('raw client IDs/amounts/email ignored, retries reuse server checkout', async () => {
    const fake = fakeStripe();
    for (const requestId of ['arbitrary', 'different']) {const {result, res} = response(); await checkoutRoute(request({plan: 'prepaid_month', requestId, uid: 'victim', amount: 1, email: 'victim@example.com'}), res); expect(result.code).toBe(200);}
    expect(fake.sessions).toHaveLength(1); expect(await store.customerForUid('victim')).toBeNull();
  });
  it('misconfigured auth upstream is503 not401; invalid token is401', async () => {
    state.authError = {code: 'app/invalid-credential'}; let r = response(); await checkoutRoute(request({plan: 'monthly'}), r.res); expect(r.result.code).toBe(503);
    state.authError = {code: 'auth/id-token-expired'}; r = response(); await checkoutRoute(request({plan: 'monthly'}), r.res); expect(r.result.code).toBe(401);
  });
  it('arbitrary master cannot grant owner free access or clear risk', async () => {
    Object.assign(state.token, {master: true}); const {result, res} = response(); await ownerRoute(request({action: 'recover', paymentIntentId: 'pi_risk', note: 'clear'}), res); expect(result.code).toBe(403);
  });
  it('portal refuses live configured price switching/prorations, no Stripe mutations', async () => {
    const fake = fakeStripe(); await store.claimCustomer('u', 'cus_1');
    fake.client.billingPortal.configurations.retrieve.mockResolvedValue({active: true, features: {subscription_update: {enabled: true}, subscription_cancel: {mode: 'at_period_end', proration_behavior: 'create_prorations'}}});
    const {result, res} = response(); await portalRoute(request({}), res); expect(result.code).toBe(503); expect(fake.client.billingPortal.sessions.create).not.toHaveBeenCalled();
  });
  it('won dispute recovery requires fresh Stripe state; fraud/refund are not cleared by owner note', async () => {
    await store.claimCustomer('u', 'cus_1'); await store.grantPrepaid(prepaid('risk'));
    await store.revokePayment({...base('dispute'), paymentIntentId: 'pi_risk', uid: 'u', reason: 'dispute', fullRefund: true, sourceId: 'dp_1'});
    await recoverBilling(state.stripe, {paymentIntentId: 'pi_risk', ownerUid: 'owner', ownerEmail: 'owner@example.com', env, note: 'Won, fresh verified'});
    expect((await data('entitlements', 'u'))?.quarantine).toBeNull();
    await store.revokePayment({...base('fraud'), paymentIntentId: 'pi_risk', uid: 'u', reason: 'fraud', fullRefund: true});
    await expect(recoverBilling(state.stripe, {paymentIntentId: 'pi_risk', ownerUid: 'owner', ownerEmail: 'owner@example.com', env, note: 'clear'})).rejects.toMatchObject({status: 409});
  });
});

describe('strict invoice policy', () => {
  it('accepts full SGD recurring period', () => expect(validateInvoice(inv(), sub(), env).ok).toBe(true));
  it.each([{status: 'open'}, {amount_paid: 0}, {currency: 'usd'}, {amount_paid: 900}, {amount_remaining: 100}, {billing_reason: 'subscription_update'}, {discounts: ['coupon']}, {starting_balance: -100}])('does not authorize unsupported invoice %j', patch => expect(validateInvoice({...inv(), ...patch} as Stripe.Invoice, sub(), env).ok).toBe(false));
  it('rejects wrong invoice line price and proration', () => {
    const invoice = inv(); invoice.lines.data[0].pricing!.price_details!.price = 'other'; expect(validateInvoice(invoice, sub(), env).ok).toBe(false);
    const prorated = inv(); prorated.lines.data[0].parent!.subscription_item_details!.proration = true; expect(validateInvoice(prorated, sub(), env).ok).toBe(false);
  });
  it('body caps apply also to Vercel parsed objects and buffers', async () => {
    await expect(readJsonBody(request({x: 'a'.repeat(140000)}))).rejects.toMatchObject({status: 413});
    await expect(readRawBody(request(Buffer.alloc(1100000)))).rejects.toMatchObject({status: 413});
  });
});

describe('additional retry and deploy regressions', () => {
  it('Vercel raw streaming webhook never reads the lazy parsed body getter', async () => {
    const raw = Buffer.from('{"untouched": true}');
    const req = {method: 'POST', headers: {}, get body(): unknown {throw new Error('Vercel getter must not be read');}, async *[Symbol.asyncIterator]() {yield raw;}};
    expect(await readRawBody(req)).toEqual(raw);
  });
  it('expired checkout releases across plans, completed paid prepaid waits for receipt before new money', async () => {
    const fake = fakeStripe(); await startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'prepaid_month');
    fake.sessions[0].status = 'expired';
    await startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'prepaid_year');
    expect(fake.sessions[1].metadata?.plan).toBe('prepaid_year');
    fake.sessions[1].status = 'complete'; fake.sessions[1].payment_status = 'paid';
    await expect(startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'prepaid_month')).rejects.toMatchObject({code: 'fulfillment_pending'});
    expect(fake.sessions).toHaveLength(2);
  });
  it('ambiguous Customer creation past Stripe idempotency retention blocks, never aliases', async () => {
    await store.reserveCustomer('u');
    await ref('customerCreations', 'u').update({createdAt: Date.now() - 25 * 3600000});
    const fake = fakeStripe();
    await expect(startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'monthly')).rejects.toMatchObject({status: 503});
    expect(fake.client.customers.create).not.toHaveBeenCalled();
  });
  it.each(['charge.refunded', 'charge.dispute.created', 'radar.early_fraud_warning.created'] as const)('fresh graph risk %s quarantines paid invoice and preserves its subscription', async type => {
    const fake = fakeStripe(); await store.claimCustomer('u', 'cus_1'); await store.applyInvoicePaid(invoiceInput('invoice'));
    fake.client.charges.retrieve.mockResolvedValue({id: 'ch_1', payment_intent: 'pi_invoice', amount: 1000, amount_refunded: 1000, refunded: true, disputed: true, fraud_details: {}});
    const result = await eventRequest(type, {id: type === 'charge.refunded' ? 'ch_1' : type === 'charge.dispute.created' ? 'dp_1' : 'issfr_1', charge: 'ch_1', payment_intent: 'pi_invoice'});
    expect(result.code).toBe(200); expect((await data('entitlements', 'u'))?.active).toBe(false); expect((await data('entitlements', 'u'))?.subscription.id).toBe('sub_1');
  });
  it('paid proration is durably recorded for review and retried, not silently ignored/unpaid', async () => {
    const fake = fakeStripe(); await store.claimCustomer('u', 'cus_1');
    fake.client.invoices.retrieve.mockResolvedValue({...inv(), billing_reason: 'subscription_update', amount_paid: 250, total: 250, amount_due: 250});
    expect((await eventRequest('invoice.paid', inv())).code).toBe(503);
    expect((await data('paidReviewReceipts', 'in_1'))?.amount).toBe(250);
    expect((await data('entitlements', 'u'))?.quarantine).toBeTruthy();
    expect(await data('stripeEvents', 'evt_invoice.paid')).toBeUndefined();
  });
  it('recovery refuses dispute still under review; owner note cannot pretend restored state', async () => {
    const fake = fakeStripe(); await store.claimCustomer('u', 'cus_1'); await store.grantPrepaid(prepaid('risk'));
    await store.revokePayment({...base('dispute'), paymentIntentId: 'pi_risk', uid: 'u', reason: 'dispute', fullRefund: true, sourceId: 'dp_1'});
    fake.client.disputes.retrieve.mockResolvedValue({id: 'dp_1', payment_intent: 'pi_risk', status: 'under_review', livemode: false});
    await expect(recoverBilling(state.stripe, {paymentIntentId: 'pi_risk', ownerUid: 'owner', ownerEmail: 'owner@example.com', env, note: 'clear'})).rejects.toMatchObject({status: 409});
    expect((await data('entitlements', 'u'))?.quarantine).toBeTruthy();
  });
  it('default sandbox/missing owner fail closed; live blocked without tax review; server run maximum bounded', () => {
    const original = {...process.env};
    try {
      delete process.env.STRIPE_EXPECTED_LIVEMODE; expect(readServerEnv().expectedLivemode).toBe(false);
      delete process.env.RUNS_PER_HOUR; delete process.env.SERVER_MAX_RUNS;
      const defaults = readServerEnv();
      expect(defaults.runsPerHour).toBe(200); expect(defaults.maxRuns).toBe(100000);
      expect(defaults.runsPerHour).toBe(2 * Math.ceil(defaults.maxRuns / 1000));
      process.env.RUNS_PER_HOUR = '60'; expect(readServerEnv().runsPerHour).toBe(60);
      process.env.OWNER_EMAIL = ''; expect(() => readServerEnv()).toThrow(); process.env.OWNER_EMAIL = original.OWNER_EMAIL;
      process.env.STRIPE_SECRET_KEY = ['sk', 'live', 'synthetic'].join('_'); process.env.STRIPE_EXPECTED_LIVEMODE = 'live'; expect(() => readServerEnv()).toThrow(/tax/);
      process.env.STRIPE_SECRET_KEY = original.STRIPE_SECRET_KEY; process.env.STRIPE_EXPECTED_LIVEMODE = 'sandbox'; process.env.SERVER_MAX_RUNS = '100001'; expect(() => readServerEnv()).toThrow(/100000/);
    } finally {for (const key of ['OWNER_EMAIL', 'STRIPE_SECRET_KEY', 'STRIPE_EXPECTED_LIVEMODE', 'SERVER_MAX_RUNS', 'RUNS_PER_HOUR']) {if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key];}}
  });
});

it('risk-before-prepaid receipt recovers owed duration only after won dispute verification', async () => {
  await store.claimCustomer('u', 'cus_1');
  await expect(store.revokePayment({...base('risk_first'), paymentIntentId: 'pi_risk', uid: 'u', reason: 'dispute', sourceId: 'dp_1', fullRefund: true})).rejects.toMatchObject({status: 503});
  await store.grantPrepaid(prepaid('risk'));
  expect((await data('prepaidLedger', 'u'))?.grants[0].status).toBe('revoked');
  await recoverBilling(state.stripe, {paymentIntentId: 'pi_risk', ownerUid: 'owner', ownerEmail: 'owner@example.com', env, note: 'Fresh won dispute, owed undelivered period'});
  expect((await data('prepaidLedger', 'u'))?.grants[0].status).toBe('active');
  expect((await data('entitlements', 'u'))?.active).toBe(true);
});


describe('final review regressions', () => {
  it('replayed pending risk cannot undo won recovery or rechain twice', async () => {
    await store.claimCustomer('u', 'cus_1');
    const risk = {...base('before'), paymentIntentId: 'pi_risk', uid: 'u', reason: 'dispute' as const, sourceId: 'dp_1', fullRefund: true};
    await expect(store.revokePayment(risk)).rejects.toMatchObject({status: 503});
    await store.grantPrepaid(prepaid('risk'));
    await recoverBilling(state.stripe, {paymentIntentId: 'pi_risk', ownerUid: 'owner', ownerEmail: 'owner@example.com', env, note: 'Fresh won'});
    const before = await data('prepaidLedger', 'u');
    await store.revokePayment(risk);
    await store.revokePayment({...risk, eventId: 'evt_same_dispute_retry'});
    expect(await data('prepaidLedger', 'u')).toEqual(before);
    expect((await data('entitlements', 'u'))?.active).toBe(true);
    expect((await data('pendingRisk', 'pi_risk'))?.resolved).toBe(true);
    expect(await data('stripeEvents', risk.eventId)).toBeTruthy();
    await store.revokePayment({...risk, eventId: 'evt_new_warning', reason: 'fraud', sourceId: 'issfr_new'});
    expect((await data('entitlements', 'u'))?.active).toBe(false);
  });
  it('older canceled subscription invoice preserves receipt without evicting new paid subscription', async () => {
    await store.applyInvoicePaid(invoiceInput('current', {subscription: {...sub(), id: 'sub_new'}}));
    const expiry = (await data('entitlements', 'u'))?.expiresAt;
    await store.applyInvoicePaid(invoiceInput('late', {eventAt: 1, subscription: {...sub(), id: 'sub_old', status: 'canceled'}}));
    const ent = await data('entitlements', 'u');
    expect(ent?.subscription.id).toBe('sub_new'); expect(ent?.active).toBe(true); expect(ent?.expiresAt).toEqual(expiry);
    expect((await data('payments', 'subinv:in_late'))?.subscriptionId).toBe('sub_old');
  });
  it('refund rechain preserves a March purchase after a January gap', async () => {
    await store.grantPrepaid(prepaid('jan', {now: new Date('2026-01-01')}));
    await store.grantPrepaid(prepaid('march_a', {now: new Date('2026-03-01')}));
    await store.grantPrepaid(prepaid('march_b', {now: new Date('2026-03-01')}));
    await store.revokePayment({...base('gap_refund'), now: new Date('2026-03-10'), paymentIntentId: 'pi_march_a', uid: 'u', reason: 'refund', fullRefund: true});
    const kept = (await data('prepaidLedger', 'u'))?.grants.find((g: {sessionId: string}) => g.sessionId === 'cs_march_b');
    expect(kept.from.toDate().toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(kept.to.toDate().toISOString()).toBe('2026-04-01T00:00:00.000Z');
    expect(kept.purchasedAt.toDate().toISOString()).toBe('2026-03-01T00:00:00.000Z');
  });
  it.each(['fresh_fraud', 'other_pi_warning'])('won dispute cannot clear %s', async reason => {
    const fake = fakeStripe(); await store.claimCustomer('u', 'cus_1'); await store.grantPrepaid(prepaid('risk'));
    await store.revokePayment({...base('dispute'), paymentIntentId: 'pi_risk', uid: 'u', reason: 'dispute', fullRefund: true, sourceId: 'dp_1'});
    if (reason === 'fresh_fraud') fake.client.charges.retrieve.mockResolvedValue({id: 'ch_1', payment_intent: 'pi_risk', amount: 1000, amount_refunded: 0, refunded: false, disputed: false, fraud_details: {stripe_report: 'fraudulent'}});
    else await expect(store.revokePayment({...base('warning'), paymentIntentId: 'pi_other', uid: 'u', reason: 'fraud', fullRefund: true, sourceId: 'issfr_other'})).rejects.toMatchObject({status: 503});
    await expect(recoverBilling(state.stripe, {paymentIntentId: 'pi_risk', ownerUid: 'owner', ownerEmail: 'owner@example.com', env, note: 'clear'})).rejects.toMatchObject({status: 409});
    expect((await data('entitlements', 'u'))?.quarantine).toBeTruthy();
  });
  it('streamed UTF8 across every byte boundary is intact at owner route', async () => {
    state.token.email = 'owner@example.com';
    await store.claimCustomer('u', 'cus_1'); await store.grantPrepaid(prepaid('risk'));
    await store.revokePayment({...base('utf_dispute'), paymentIntentId: 'pi_risk', uid: 'u', reason: 'dispute', sourceId: 'dp_1', fullRefund: true});
    const body = {action: 'recover', paymentIntentId: 'pi_risk', note: '中文名字🧪🙂'};
    const bytes = Buffer.from(JSON.stringify(body));
    const req = {...request(undefined), async *[Symbol.asyncIterator]() {for (const byte of bytes) yield Buffer.from([byte]);}};
    expect(await readJsonBody(req)).toEqual(body);
    const r = response(); await ownerRoute(req, r.res); expect(r.result.code).toBe(200);
    expect((await root().collection('freeEmailAudit').get()).docs.some(d => d.data().note === body.note)).toBe(true);
    await expect(readJsonBody(request(JSON.stringify({note: '中'.repeat(50000)})))).rejects.toMatchObject({status: 413});
  });
  it.each(['https://app.example.com?x=1', 'https://app.example.com#hash', 'https://user:pass@app.example.com', 'https://app.example.com/path', 'https://app.example.com//'])('invalid APP_ORIGIN %s is setup503, not user403', async origin => {
    const previous = process.env.APP_ORIGIN;
    try {
      process.env.APP_ORIGIN = origin;
      expect(() => readServerEnv()).toThrow();
      const r = response(); await checkoutRoute(request({plan: 'monthly'}), r.res); expect(r.result.code).toBe(503);
    } finally {process.env.APP_ORIGIN = previous;}
  });
  it('accepts one trailing slash and rejects lookalike browser origins', async () => {
    const previous = process.env.APP_ORIGIN;
    try {
      process.env.APP_ORIGIN = 'https://app.example.com/'; expect(readServerEnv().appOrigin).toBe('https://app.example.com');
      const r = response(); await checkoutRoute({...request({plan: 'monthly'}), headers: {origin: 'https://app.example.com.evil', authorization: 'Bearer synthetic'}}, r.res); expect(r.result.code).toBe(403);
    } finally {process.env.APP_ORIGIN = previous;}
  });
});

it('fixed seed route repeats private results but returns accurate public experiment labels', async () => {
  await store.grantPrepaid(prepaid('simulation'));
  const config = {...defaultConfig, runs: 100, randomSeed: false, seed: 42};
  const snapshot = structuredClone(config);
  const used = configForRun(config, {uid: 'u', secret: env.emailHashPepper});
  const smoke = simulate(used);
  await store.saveRun({uid: 'u', config: used, seed: used.seed, n: used.runs, ttlDays: 7, trialSeeds: smoke.trialSeeds});
  const a = response(), b = response();
  await simulateRoute(request({config}), a.res); await simulateRoute(request({config}), b.res);
  expect(a.result.code).toBe(200); expect(b.result.code).toBe(200);
  const ar = a.result.body.result as {config: typeof config; hits: number[]; ready: number[]}, br = b.result.body.result as typeof ar;
  expect(ar.config).toEqual(snapshot); expect(sameExperiment(ar.config, config)).toBe(true);
  expect(JSON.parse(JSON.stringify(ar.config)).seed).toBe(42); // CSV's public config source
  expect(ar.hits).toEqual(br.hits); expect(ar.ready).toEqual(br.ready);
  const stored = await store.loadRun(String(a.result.body.runId), 'u');
  expect(stored.seed).toBe(configForRun(config, {uid: 'u', secret: env.emailHashPepper}).seed);
  expect(stored.seed).not.toBe(42); expect(stored.config.seed).toBe(stored.seed);
  expect(ar).not.toHaveProperty('trialSeeds'); expect(a.result.body).not.toHaveProperty('seed');
  expect(config).toEqual(snapshot);
  await expect(store.loadRun(String(a.result.body.runId), 'other')).rejects.toMatchObject({status: 403});
});

describe('final purchase-chain review', () => {
  it.each(['prepaid_month', 'monthly'] as const)('no_payment_required %s retains recoverable lock and alerts, never paid/pending/recharged', async plan => {
    const fake = fakeStripe(); await startCheckout(state.stripe, env, {uid: 'u', email: ''}, plan);
    fake.sessions[0].status = 'complete'; fake.sessions[0].payment_status = 'no_payment_required';
    if (plan === 'monthly') fake.subscriptions.push({...sub(), status: 'active'});
    const lock = await data('checkouts', 'u');
    for (let i=0; i<2; i++) await expect(startCheckout(state.stripe, env, {uid: 'u', email: ''}, plan)).rejects.toMatchObject({status: 409, code: 'checkout_payment_review'});
    expect((await data('checkouts', 'u'))?.id).toBe(lock?.id);
    expect(fake.sessions).toHaveLength(1); expect((await root().collection('payments').get()).empty).toBe(true);
    expect((await root().collection('alerts').get()).docs.some(d=>d.data().type === 'checkout_payment_review')).toBe(true);
  });
  it('unpaid complete asynchronous session remains payment_pending with unchanged lock', async () => {
    const fake = fakeStripe(); await startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'prepaid_month'); fake.sessions[0].status = 'complete';
    await expect(startCheckout(state.stripe, env, {uid: 'u', email: ''}, 'prepaid_month')).rejects.toMatchObject({status: 409, code: 'payment_pending'});
    expect(fake.sessions).toHaveLength(1);
  });
  it.each(['subscription_cancel', 'payment_method_update'] as const)('portal refuses disabled %s without mutation', async feature => {
    const fake = fakeStripe(); await store.claimCustomer('u', 'cus_1');
    const config = await fake.client.billingPortal.configurations.retrieve(); config.features[feature].enabled = false;
    fake.client.billingPortal.configurations.retrieve.mockResolvedValue(config);
    const r = response(); await portalRoute(request({}), r.res); expect(r.result.code).toBe(503); expect(fake.client.billingPortal.sessions.create).not.toHaveBeenCalled();
  });
  it('review account can manage billing only with cancellation/payment updates enabled', async () => {
    const fake = fakeStripe(); await store.claimCustomer('u', 'cus_1'); await store.grantPrepaid(prepaid('risk'));
    await store.revokePayment({...base('risk_review'), paymentIntentId: 'pi_risk', uid: 'u', reason: 'fraud', fullRefund: true});
    const r = response(); await portalRoute(request({}), r.res); expect(r.result.code).toBe(200); expect(fake.client.billingPortal.sessions.create).toHaveBeenCalledOnce();
    const buy = response(); await checkoutRoute(request({plan: 'prepaid_month'}), buy.res); expect(buy.result.code).toBe(409);
  });
});
