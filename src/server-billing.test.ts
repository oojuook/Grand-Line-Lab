import {describe,expect,it} from 'vitest';
import {addCalendarMonths,addCalendarYears,addDuration,stackExpiry} from './server/dates';
import {emailHash,maskEmail,normalizeEmail} from './server/allowlist';
import {rechainGrants,recomputeEntitlement,resolveEntitlement,type PrepaidGrant} from './server/entitlement';
import {changeFreeEmail} from './server/owner';
import {SEED_CHUNK,decodeSeeds,encodeSeeds} from './server/seeds';
import {PLANS,periodEndFromSubscription,sessionPaid,verifyPaidSession} from './server/stripe-plans';

const priceIds={priceMonthly:'price_m',priceYearly:'price_y',pricePrepaidMonth:'price_pm',pricePrepaidYear:'price_py'};

describe('calendar prepaid durations',()=>{
 it('uses the same calendar day with month-end clamping',()=>{
  expect(addCalendarMonths(new Date(Date.UTC(2026,0,31)),1).toISOString()).toBe('2026-02-28T00:00:00.000Z');
  expect(addCalendarMonths(new Date(Date.UTC(2024,0,31)),1).toISOString()).toBe('2024-02-29T00:00:00.000Z');
  expect(addCalendarMonths(new Date(Date.UTC(2026,0,15)),1).toISOString()).toBe('2026-02-15T00:00:00.000Z');
  expect(addCalendarYears(new Date(Date.UTC(2024,1,29)),1).toISOString()).toBe('2025-02-28T00:00:00.000Z');
 });
 it('stacks from max(now, current expiry) without lost time',()=>{
  const now=new Date(Date.UTC(2026,0,1));
  const early=stackExpiry(now,new Date(Date.UTC(2026,0,20)),{months:1});
  expect(early.from.toISOString()).toBe('2026-01-20T00:00:00.000Z');
  expect(early.to.toISOString()).toBe('2026-02-20T00:00:00.000Z');
  const late=stackExpiry(now,new Date(Date.UTC(2025,11,1)),{months:1});
  expect(late.from.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  expect(addDuration(new Date(Date.UTC(2026,0,1)),{years:1}).toISOString()).toBe('2027-01-01T00:00:00.000Z');
 });
});

const grant=(id:string,from:string,to:string,plan:PrepaidGrant['plan']='prepaid_month'):PrepaidGrant=>({id,plan,from:new Date(from),to:new Date(to),status:'active',sessionId:`cs_${id}`,paymentIntentId:`pi_${id}`});

describe('refunds remove exactly the refunded paid duration',()=>{
 it('re-chains the remaining months from the first kept start',()=>{
  // All three months were bought together in January, not in March.
  const grants=[grant('a','2026-01-01','2026-02-01'),grant('b','2026-02-01','2026-03-01'),grant('c','2026-03-01','2026-04-01')].map(g=>({...g,purchasedAt:new Date('2026-01-01')}));
  const refunded=grants.map(g=>g.id==='b'?{...g,status:'revoked' as const}:g);
  const chained=rechainGrants(refunded);
  const active=chained.filter(g=>g.status==='active');
  expect(active.map(g=>g.to.toISOString())).toEqual(['2026-02-01T00:00:00.000Z','2026-03-01T00:00:00.000Z']);
  // The latest paid month no longer silently extends to April.
  expect(recomputeEntitlement({grants:chained,now:new Date('2026-02-10T00:00:00.000Z')}).expiresAt?.toISOString()).toBe('2026-03-01T00:00:00.000Z');
 });
 it('does not extend a later legitimate payment when an older one is refunded',()=>{
  const grants=[grant('a','2026-01-01','2026-02-01','prepaid_year'),grant('b','2026-02-01','2027-02-01','prepaid_year')];
  const chained=rechainGrants(grants.map(g=>g.id==='a'?{...g,status:'revoked' as const}:g));
  expect(chained[1].from.toISOString()).toBe('2026-02-01T00:00:00.000Z');
  expect(chained[1].to.toISOString()).toBe('2027-02-01T00:00:00.000Z');
 });
});

describe('entitlement resolution',()=>{
 const base={ownerEmail:'owner@example.com',emailHash:'h',now:new Date('2026-12-03T00:00:00.000Z')};
 it('grants the exact owner e-mail permanently and never via master',()=>{
  expect(resolveEntitlement({...base,tokenEmail:'owner@example.com',allowlisted:false}).active).toBe(true);
  expect(resolveEntitlement({...base,tokenEmail:'OWNER@example.com',allowlisted:false}).active).toBe(false);
  expect(resolveEntitlement({...base,tokenEmail:'master@example.com',allowlisted:false,doc:{active:true,plan:'master',source:'stripe',quarantined:false}}).active).toBe(false);
 });
 it('grants the hashed allowlist and honours quarantine',()=>{
  expect(resolveEntitlement({...base,tokenEmail:null,allowlisted:true}).active).toBe(true);
  const view=resolveEntitlement({...base,tokenEmail:'u@example.com',allowlisted:false,doc:{active:true,plan:'monthly',source:'stripe',expiresAt:{toDate:()=>new Date('2027-01-01T00:00:00.000Z')},quarantined:true}});
  expect(view.active).toBe(false);
  expect(view.quarantined).toBe(true);
 });
 it('requires an unexpired paid plan and labels prepaid as prepaid, not PayNow',()=>{
  const active=resolveEntitlement({...base,tokenEmail:'u@example.com',allowlisted:false,doc:{active:true,plan:'prepaid_year',source:'prepaid',expiresAt:{toDate:()=>new Date('2027-01-01T00:00:00.000Z')}}});
  expect(active.source).toBe('prepaid');
  const expired=resolveEntitlement({...base,tokenEmail:'u@example.com',allowlisted:false,doc:{active:true,plan:'monthly',source:'stripe',expiresAt:{toDate:()=>new Date('2026-12-02T00:00:00.000Z')}}});
  expect(expired.active).toBe(false);
 });
 it('reads the newest subscription item period end',()=>{
  const end=periodEndFromSubscription({items:{data:[{current_period_end:1000},{current_period_end:2000,price:{id:'price_m'}}]}});
  expect(end?.toISOString()).toBe(new Date(2000*1000).toISOString());
 });
});

describe('paid checkout verification',()=>{
 const session={id:'cs_1',mode:'payment',livemode:false,currency:'sgd',amount_total:1000,payment_status:'paid',metadata:{plan:'prepaid_month',uid:'u'},line_items:{data:[{quantity:1,price:{id:'price_pm'}}]}};
 it('accepts the exact prepaid plan',()=>{
  expect(verifyPaidSession({session,plan:'prepaid_month',env:priceIds,expectedLivemode:false})).toEqual({ok:true});
 });
 it('rejects a missing price, wrong amount, mode or livemode',()=>{
  expect(verifyPaidSession({session:{...session,line_items:{data:[{quantity:1,price:null}]}},plan:'prepaid_month',env:priceIds,expectedLivemode:false})).toEqual({ok:false,reason:'price_missing'});
  expect(verifyPaidSession({session:{...session,amount_total:900},plan:'prepaid_month',env:priceIds,expectedLivemode:false})).toEqual({ok:false,reason:'amount_mismatch'});
  expect(verifyPaidSession({session:{...session,mode:'subscription'},plan:'prepaid_month',env:priceIds,expectedLivemode:false})).toEqual({ok:false,reason:'mode_mismatch'});
  expect(verifyPaidSession({session:{...session,livemode:true},plan:'prepaid_month',env:priceIds,expectedLivemode:false})).toEqual({ok:false,reason:'livemode_mismatch'});
  expect(verifyPaidSession({session:{...session,metadata:{plan:'prepaid_year',uid:'u'}},plan:'prepaid_month',env:priceIds,expectedLivemode:false})).toEqual({ok:false,reason:'plan_mismatch'});
 });
 it('never fulfils a no_payment_required session',()=>{
  expect(sessionPaid({...session,payment_status:'no_payment_required'})).toBe(false);
  expect(PLANS.prepaid_year.amount).toBe(10000);
 });
});

describe('owner free-access identity',()=>{
 const pepper='pepper-pepper-pepper-pepper-32';
 it('normalizes and masks without storing the raw address',()=>{
  expect(normalizeEmail('  Alice@Example.COM ')).toBe('alice@example.com');
  expect(maskEmail('Alice@Example.com')).toBe('a*@example.com');
  expect(emailHash('Alice@Example.com',pepper)).toBe(emailHash(' alice@example.com',pepper));
  expect(()=>emailHash('a@example.com','')).toThrow();
 });
 it('rejects malformed targets and keeps actions narrow',()=>{
  expect(changeFreeEmail('grant','not-an-email')).toMatchObject({ok:false,code:'invalid_email'});
  const ok=changeFreeEmail('grant','USER@Example.com ');
  expect(ok).toEqual({ok:true,email:'user@example.com'});
 });
});

describe('chunked per-trial seeds',()=>{
 it('round-trips 32-bit states across chunk boundaries without loss',()=>{
  const seeds=new Uint32Array(SEED_CHUNK*2+7);
  for(let i=0;i<seeds.length;i++)seeds[i]=(i*2654435761)>>>0;
  expect(seeds.length).toBeGreaterThan(SEED_CHUNK*2);
  const encoded=encodeSeeds(seeds.subarray(0,SEED_CHUNK));
  const decoded=decodeSeeds(encoded);
  expect(decoded.length).toBe(SEED_CHUNK);
  expect(Array.from(decoded.slice(0,5))).toEqual(Array.from(seeds.slice(0,5)));
  expect(Array.from(decoded.slice(-3))).toEqual(Array.from(seeds.slice(SEED_CHUNK-3,SEED_CHUNK)));
  // ~40 KB binary per 10k seeds, well under the 1 MiB document limit.
  expect(Buffer.from(encoded,'base64').length).toBe(SEED_CHUNK*4);
 });
});
