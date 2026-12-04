import {useCallback, useEffect, useState} from 'react';
import {ArrowDown, FlaskConical, Library, Loader2, Shuffle, Target} from 'lucide-react';
import {configError, type Config} from './engine';
import {libraryCards, targetIds} from './cards';
import {useWorkingDraft} from './useWorkingDraft';
import {Controls} from './components/Controls';
import {Results} from './components/Results';
import {GameReplay} from './components/GameReplay';
import {SavedDecks} from './components/SavedDecks';
import {DeckAndModel} from './components/DeckAndModel';
import {CardLibrary} from './components/CardLibrary';
import {Button, cn} from './components/ui/button';
import {useSimulation} from './useSimulation';
import {AccountPanelView} from './components/AccountPanel';
import {CloudSavedDecks} from './components/CloudSavedDecks';
import {useGoogleAuth} from './auth/useGoogleAuth';
import {useEntitlement} from './useEntitlement';
import {Landing, Paywall} from './components/Landing';
import {OwnerAccess} from './components/OwnerAccess';
import {createCheckout, errorMessage, openPortal} from './api';
import alvida from './assets/alvida.webp';
import smallAlvida from './assets/alvida-small.webp';

// No entitlement means no lab: only the public landing, pricing and sign-in
// screens are reachable. All paid routes are server-authoritative.
export default function App() {
  const account = useGoogleAuth();
  const entitlement = useEntitlement(account.user, account.loading);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const query = typeof window === 'undefined' ? '' : window.location.search;

  // Stripe grants entitlement via webhooks, never via the success URL. Poll a few
  // times after the redirect so the purchase appears without a manual reload.
  const poll = useCallback(async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      await entitlement.refresh();
      await new Promise(resolve => setTimeout(resolve, 2500));
    }
  }, [entitlement.refresh]);
  useEffect(() => {
    if (!account.user || !query.includes('checkout=success')) return;
    setNotice('Payment received. Access appears as soon as Stripe confirms the payment.');
    void poll();
    history.replaceState(null, '', window.location.pathname);
  }, [account.user, query, poll]);

  const checkout = async (plan: string) => {
    if (!account.user) return;
    setBusy(plan); setNotice('');
    try { window.location.assign((await createCheckout(account.user, plan)).url); }
    catch (cause) { setNotice(errorMessage(cause)); setBusy(''); }
  };
  const manage = async () => {
    if (!account.user) return;
    setBusy('portal'); setNotice('');
    try { window.location.assign((await openPortal(account.user)).url); }
    catch (cause) { setNotice(errorMessage(cause)); setBusy(''); }
  };

  if (!account.user) return <Landing account={account}/>;
  if (entitlement.loading) return <div className="min-h-screen bg-paper grid place-items-center text-slate-500 text-sm"><span className="flex items-center gap-2"><Loader2 size={16} className="animate-spin"/>Checking your access…</span></div>;
  if (!entitlement.entitlement.active) return <Paywall underReview={entitlement.entitlement.quarantined} account={account} entitlementError={entitlement.error} onRefresh={() => void entitlement.refresh()} onManage={() => void manage()} busy={busy} onBuy={plan => void checkout(plan)} notice={notice}/>;

  return <SessionLab key={account.user.uid} account={account} owner={entitlement.entitlement.owner} notice={notice} onRefresh={() => void entitlement.refresh()} onManage={() => void manage()}/>;
}

function SessionLab({account, owner, notice, onRefresh, onManage}: {
  account: ReturnType<typeof useGoogleAuth>;
  owner: boolean;
  notice: string;
  onRefresh: () => void;
  onManage: () => void;
}) {
  const {config, setConfig, saveWarning} = useWorkingDraft(account.user?.uid);
  const [page, setPage] = useState<'library' | 'simulator'>(window.location.hash === '#simulator' ? 'simulator' : 'library');
  const sim = useSimulation(account.user);
  const update = (next: Config) => { sim.clearError(); setConfig({...next, keepCardIds: next.keepCardIds.filter(id => !targetIds(next.target).includes(id))}); };
  const navigate = (next: 'library' | 'simulator') => { setPage(next); history.replaceState(null, '', next === 'library' ? '#cards' : '#simulator'); window.scrollTo({top: 0, behavior: 'smooth'}); };
  return <div className="min-h-screen bg-paper text-ink"><header className="border-b border-stone-200/70"><div className="page-width flex items-center justify-between h-20 gap-4"><button type="button" onClick={() => navigate('library')} className="flex items-center gap-3 font-display text-sm sm:text-xl font-extrabold"><span className="brand-mark"><FlaskConical size={22}/></span>Grand Line Lab<span className="hidden md:inline text-xs uppercase tracking-widest font-sans font-medium text-slate-400 ml-2">One Piece TCG</span></button><nav className="flex gap-2 text-sm text-slate-500"><button type="button" onClick={() => navigate('library')} aria-pressed={page === 'library'} className={cn('nav-tab', page === 'library' && 'active')}><Library size={15} className="hidden sm:inline"/>Card library</button><button type="button" onClick={() => navigate('simulator')} aria-pressed={page === 'simulator'} className={cn('nav-tab', page === 'simulator' && 'active')}><FlaskConical size={15} className="hidden sm:inline"/>Simulator</button></nav></div></header>
    <AccountPanelView account={account}/>
    {(notice || owner) && <div className="page-width mt-3 space-y-2">{notice && <p role="status" className="text-sm text-emerald-800">{notice}</p>}<p className="text-xs text-slate-500">Plan access is active. <button type="button" className="underline font-semibold" onClick={onRefresh}>Refresh access</button> · <button type="button" className="underline font-semibold" onClick={onManage}>Manage billing</button></p></div>}
    {saveWarning && <p role="alert" className="page-width text-sm text-red-700 mt-3">{saveWarning}</p>}
    <main className="page-width pb-12">
      {account.user && <CloudSavedDecks uid={account.user.uid} verifiedGoogle={account.verifiedGoogle} config={config} setConfig={update} running={sim.running}/>}
      {page === 'library' ? <CardLibrary config={config} setConfig={update} running={sim.running} openSimulator={() => navigate('simulator')} saveWarning={saveWarning}/> : <>
        <section className="hero-section relative grid lg:grid-cols-3 gap-6 items-center py-10 md:py-14"><div className="lg:col-span-2 relative z-10"><p className="eyebrow flex gap-2 items-center"><span className="h-2 w-2 rounded-full bg-accent"/>Your deck · your experiment</p><h1 className="font-display font-extrabold leading-tight mt-4 text-4xl md:text-5xl">Will your card show up<br/><span className="text-accent">when you need it?</span></h1><p className="mt-5 text-slate-500 max-w-xl text-base leading-relaxed">Turn three. Five DON. A thousand opening hands.<br className="hidden sm:inline"/>Build your deck, then test its draw odds.</p><div className="flex flex-wrap gap-x-5 gap-y-2 mt-6 text-xs font-semibold text-slate-500"><span className="flex gap-2 items-center"><Target size={15}/>Any target in your deck</span><span className="flex gap-2 items-center"><Shuffle size={15}/>Real full-hand mulligan</span><a href="#simulator" className="flex gap-2 items-center text-accent">Set up your run<ArrowDown size={15}/></a></div></div><div className="hero-art hidden lg:flex" aria-label="Two Alvida card versions"><div className="art-orbit"/><img className="small-card" src={smallAlvida} alt="4-cost Alvida ST25-001"/><img className="main-card" src={alvida} alt="9-cost Alvida EB05-021"/><span className="art-caption">Your next draw is a possibility.</span></div></section>
        <div className="panel p-4 flex flex-wrap items-center justify-between gap-3 mb-6"><p className="text-sm text-slate-500"><b className="text-ink">Your deck isn’t limited to Buggy.</b> Browse {libraryCards.length.toLocaleString()} card numbers and build something new.</p><Button variant="outline" size="sm" onClick={() => navigate('library')}>Edit in card library</Button></div>
        <div id="simulator" className="simulator-grid grid lg:grid-cols-3 gap-6 items-start scroll-mt-6"><Controls config={config} setConfig={update} running={sim.running} done={sim.done} error={sim.error || configError(config)} run={() => void sim.run(config)} cancel={sim.cancel}/><div className="lg:col-span-2"><Results result={sim.result} config={config} running={sim.running}/></div></div>
        {sim.result && <div className="mt-6"><GameReplay result={sim.result} user={account.user}/></div>}
        <DeckAndModel config={config} setConfig={update} running={sim.running}/>
      </>}
      {owner && account.user && <div className="mt-6"><OwnerAccess user={account.user}/></div>}
      <footer className="mt-12 border-t border-stone-200 pt-6 flex flex-wrap gap-3 items-center justify-between text-xs text-slate-400"><span className="font-display font-bold text-ink">Grand Line Lab <span className="font-sans font-normal text-slate-400 ml-2">Build. Shuffle. Test.</span></span><span>Server-run simulations · private account decks</span></footer>
    </main>
  </div>;
}
