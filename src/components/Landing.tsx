import {ArrowRight, CheckCircle2, FlaskConical, ShieldCheck, Sparkles} from 'lucide-react';
import type {useGoogleAuth} from '../auth/useGoogleAuth';
import {Button} from './ui/button';
import alvida from '../assets/alvida.webp';

import {PLANS_PUBLIC} from '../billing-plans';
export {PLANS_PUBLIC} from '../billing-plans';

// Public landing page. Reachable signed out; it contains no simulator.
export function Landing({account}: {account: ReturnType<typeof useGoogleAuth>}) {
  return <div className="min-h-screen bg-paper text-ink">
    <header className="border-b border-stone-200/70"><div className="page-width flex items-center justify-between h-20 gap-4">
      <span className="flex items-center gap-3 font-display text-sm sm:text-xl font-extrabold"><span className="brand-mark"><FlaskConical size={22}/></span>Grand Line Lab</span>
      <Button size="sm" onClick={account.signIn} disabled={account.loading || account.busy || !!account.setupError}>Sign in with Google</Button>
    </div></header>
    {account.setupError && <p role="status" className="page-width py-3 text-sm text-amber-800">{account.setupError}</p>}
    <main className="page-width py-14 grid lg:grid-cols-3 gap-10 items-center">
      <div className="lg:col-span-2">
        <p className="eyebrow flex gap-2 items-center"><span className="h-2 w-2 rounded-full bg-accent"/>One Piece TCG draw lab</p>
        <h1 className="font-display font-extrabold leading-tight mt-4 text-4xl md:text-5xl">Will your card show up<br/><span className="text-accent">when you need it?</span></h1>
        <p className="mt-5 text-slate-500 max-w-xl leading-relaxed">Deterministic Monte Carlo over your exact 50-card deck: mulligan rules, DON curve, supported searches and a full action-by-action replay. Paid access runs on the server, so the numbers cannot be faked in the browser.</p>
        <ul className="mt-6 space-y-2 text-sm text-slate-600">
          <li className="flex gap-2 items-center"><CheckCircle2 size={16}/>Up to 100,000 games per run</li>
          <li className="flex gap-2 items-center"><CheckCircle2 size={16}/>Deterministic, replayable trials</li>
          <li className="flex gap-2 items-center"><CheckCircle2 size={16}/>Private cloud decks for your Google account</li>
        </ul>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button onClick={account.signIn} disabled={account.loading || account.busy || !!account.setupError}>Sign in with Google<ArrowRight size={15}/></Button>
          <Button variant="outline" asChild><a href="#pricing">See plans</a></Button>
        </div>
      </div>
      <div className="hidden lg:flex justify-center"><img className="main-card" src={alvida} alt="9-cost Alvida EB05-021"/></div>
    </main>
    <section id="pricing" className="page-width pb-16">
      <h2 className="font-display font-bold text-2xl">Plans</h2>
      <p className="field-note mt-1">Prices in Singapore dollars. Taxes, where they apply, are shown by Stripe Checkout before you pay.</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
        {PLANS_PUBLIC.map(plan => <div key={plan.key} className="panel p-5">
          <span className="text-xs uppercase tracking-widest text-slate-400">{plan.key.includes('prepaid') ? 'Prepaid' : 'Subscription'}</span>
          <h3 className="font-display font-bold mt-2">{plan.name}</h3>
          <p className="font-display text-2xl font-bold mt-3">{plan.price}</p>
          <p className="field-note mt-2">{plan.detail}</p>
        </div>)}
      </div>
      <p className="field-note mt-4 flex gap-2 items-center"><ShieldCheck size={14}/>Sign in first, then choose a plan. Checkout supports the payment methods available on the Stripe account, including PayNow for one-time payments.</p>
    </section>
    <footer className="mt-6 border-t border-stone-200 py-6 text-xs text-slate-400 page-width">Grand Line Lab · fan-made draw simulator · not affiliated with the official card game</footer>
  </div>;
}

// Signed-in but not entitled: the entire lab is blocked behind this screen.
export function Paywall({account, entitlementError, onRefresh, onManage, busy, onBuy, notice, underReview = false}: {
  account: ReturnType<typeof useGoogleAuth>;
  entitlementError: string;
  onRefresh: () => void;
  onManage: () => void;
  busy: string;
  onBuy: (plan: string) => void;
  notice: string;
  underReview?: boolean;
}) {
  return <div className="min-h-screen bg-paper text-ink">
    <header className="border-b border-stone-200/70"><div className="page-width flex items-center justify-between h-20 gap-4">
      <span className="flex items-center gap-3 font-display text-xl font-extrabold"><span className="brand-mark"><FlaskConical size={22}/></span>Grand Line Lab</span>
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span className="truncate max-w-[16rem]">{account.user?.email}</span>
        <Button size="sm" variant="outline" onClick={account.signOut} disabled={account.busy}>Sign out</Button>
      </div>
    </div></header>
    <main className="page-width py-10 max-w-4xl">
      <p className="eyebrow flex gap-2 items-center"><Sparkles size={15}/>One step left</p>
      <h1 className="font-display font-extrabold text-3xl md:text-4xl mt-3">{underReview ? '付款审核中' : 'Choose a plan to open the lab'}</h1>
      <p className="mt-3 text-slate-500">The simulator, saved decks and detailed replays require an active plan. Nothing is charged twice: an active subscription is never re-sold.</p>
      {underReview && <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Payment under review. Contact the owner; purchases are paused. You can still manage or cancel existing billing below.</p>}
      {notice && <p role="status" className="mt-4 rounded-xl bg-stone-100 p-3 text-sm">{notice}</p>}
      {entitlementError && <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{entitlementError} <button type="button" onClick={onRefresh} className="underline font-semibold">Retry</button></p>}
      <div className="grid sm:grid-cols-2 gap-4 mt-8">
        {PLANS_PUBLIC.map(plan => <div key={plan.key} className="panel p-5 flex flex-col">
          <span className="text-xs uppercase tracking-widest text-slate-400">{plan.key.includes('prepaid') ? 'One-time' : 'Recurring'}</span>
          <h2 className="font-display font-bold mt-2">{plan.name}</h2>
          <p className="font-display text-2xl font-bold mt-2">{plan.price}</p>
          <p className="field-note mt-2 flex-1">{plan.detail}</p>
          <Button className="mt-4" onClick={() => {if (!underReview) onBuy(plan.key);}} disabled={!!busy || underReview}>{busy === plan.key ? 'Opening Checkout…' : 'Continue to Checkout'}</Button>
        </div>)}
      </div>
      <p className="field-note mt-6">Already paid on another device? <button type="button" className="underline font-semibold" onClick={onRefresh}>Refresh access</button>. Manage or cancel an existing plan in the <button type="button" className="underline font-semibold" onClick={onManage}>billing portal</button>.</p>
    </main>
  </div>;
}
