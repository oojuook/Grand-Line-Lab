import {useCallback, useEffect, useState} from 'react';
import type {User} from 'firebase/auth';
import {ShieldCheck, UserMinus, UserPlus} from 'lucide-react';
import {changeFreeEmail, errorMessage, listFreeEmails, recoverQuarantine, type FreeEmailEntry} from '../api';
import {Button} from './ui/button';

// Owner-only free e-mail management. The server re-checks that the Google token
// e-mail exactly matches OWNER_EMAIL; this UI is a convenience, not the control.
export function OwnerAccess({user}: {user: User}) {
  const [entries, setEntries] = useState<FreeEmailEntry[]>([]);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try { const {entries} = await listFreeEmails(user); setEntries(entries); }
    catch (cause) { setError(errorMessage(cause)); }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const change = async (action: 'grant' | 'revoke', target: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await changeFreeEmail(user, action, target);
      setNotice(`${action === 'grant' ? 'Granted' : 'Revoked'} free access for ${target}.`);
      setEmail('');
      await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };

  return <section className="panel p-5" aria-labelledby="owner-access-title">
    <div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={16}/>Owner · free access list</div>
    <h3 id="owner-access-title" className="font-display font-bold text-lg mt-2">Verified e-mail allowlist</h3>
    <p className="field-note mt-1">Only e-mails from a verified Google account with an exact server-side match are stored, as SHA-256 hashes. Master claims never grant free access.</p>
    <form className="flex flex-wrap gap-2 items-end mt-4" onSubmit={e => { e.preventDefault(); if (email.trim()) void change('grant', email); }}>
      <label className="control-label flex-1 min-w-[14rem]">Verified Google e-mail<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="off"/></label>
      <Button type="submit" size="sm" disabled={busy}><UserPlus size={14}/>Grant access</Button>
    </form>
    {notice && <p role="status" className="mt-3 text-xs text-emerald-700">{notice}</p>}
    {error && <p role="alert" className="mt-3 text-xs text-red-700">{error}</p>}
    <ul className="mt-4 space-y-2 text-xs">
      {entries.length === 0 && <li className="text-slate-400">No free e-mails granted.</li>}
      {entries.map(entry => <li key={entry.emailHash} className="flex items-center justify-between gap-3 rounded-lg bg-stone-50 px-3 py-2">
        <span className="space-y-0.5"><b className="block">{entry.mask}</b><span className="font-mono text-[10px] text-slate-400 break-all">{entry.emailHash}</span></span>
        <span className={entry.active ? 'valid-pill' : 'invalid-pill'}>{entry.active ? 'Active' : 'Revoked'}</span>
        {entry.active && <Button size="sm" variant="outline" disabled={busy} onClick={() => { const value = window.prompt('Re-enter the exact verified Google e-mail to revoke it:'); if (value) void change('revoke', value); }}><UserMinus size={14}/>Revoke</Button>}
      </li>)}
    </ul>
    <p className="field-note mt-3">Revoke needs the exact address again because only keyed hashes and masks are stored.</p>
    <form className="mt-5 border-t border-stone-200 pt-4 space-y-2" onSubmit={e => { e.preventDefault(); const data = new FormData(e.currentTarget); const pi = String(data.get('paymentIntent') ?? ''); const note = String(data.get('note') ?? ''); if (pi && note) { setBusy(true); setError(''); recoverQuarantine(user, pi, note).then(result => setNotice(`Quarantine cleared for ${result.uid}.`)).catch(cause => setError(errorMessage(cause))).finally(() => setBusy(false)); } }}>
      <p className="text-sm font-semibold">Audited billing recovery</p>
      <p className="field-note">Only won disputes can be recovered here, after fresh Stripe validation. Refunds, fraud warnings and invoice-policy exceptions require operator reconciliation. Account quarantine does not cancel auto-renewal: billing cancellation requires explicit operator action.</p>
      <label className="control-label">PaymentIntent id<input name="paymentIntent" placeholder="pi_…" required/></label>
      <label className="control-label">Reason<input name="note" required maxLength={500}/></label>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>Clear quarantine</Button>
    </form>
  </section>;
}
