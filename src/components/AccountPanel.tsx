import {LogIn, LogOut, RefreshCw, ShieldCheck} from 'lucide-react';
import {useGoogleAuth} from '../auth/useGoogleAuth';
import {Button} from './ui/button';

export function AccountPanel() {
  const account = useGoogleAuth();
  return <AccountPanelView account={account}/>;
}
export function AccountPanelView({account}: {account: ReturnType<typeof useGoogleAuth>}) {
  const disabled = account.loading || account.busy || !!account.setupError;
  return <section aria-label="Google account" className="border-b border-stone-200/70 bg-white/60">
    <div className="page-width py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
          {account.loading ? <span>Checking account…</span> : account.user ? <>
            <span className="font-semibold text-ink break-all">{account.user.displayName || account.user.email || 'Google account'}</span>
            <span className={account.master ? 'valid-pill' : 'rounded-full bg-stone-100 px-3 py-1 font-semibold'}>
              {account.master ? <span className="inline-flex items-center gap-1"><ShieldCheck size={13}/>Master</span> : 'Member'}
            </span>
          </> : <span className="font-semibold text-ink">Guest · Google login is optional</span>}
        </div>
        <p className="mt-1">Guest decks stay in this browser. Account named decks sync only when cloud saving is enabled; sign-in never uploads guest lists.</p>
        {account.master && <p className="mt-1">Verified master claim · no management API or access to other users’ data is provided.</p>}
      </div>
      <div className="flex items-center gap-2">
        {account.user ? <>
          <Button size="sm" variant="outline" disabled={disabled} onClick={account.refreshRole}><RefreshCw size={14}/>Refresh role</Button>
          <Button size="sm" variant="outline" disabled={disabled} onClick={account.signOut}><LogOut size={14}/>{account.busy ? 'Working…' : 'Sign out'}</Button>
        </> : <Button size="sm" variant="outline" disabled={disabled} onClick={account.signIn}><LogIn size={14}/>{account.busy ? 'Signing in…' : 'Sign in with Google'}</Button>}
      </div>
      {account.setupError && <p role="status" className="w-full text-xs text-amber-800">{account.setupError}</p>}
      {account.error && <p role="alert" className="w-full text-xs text-red-700">{account.error}</p>}
    </div>
  </section>;
}
