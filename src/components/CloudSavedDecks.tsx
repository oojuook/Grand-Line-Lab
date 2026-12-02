import {useState} from 'react';
import {Save, FolderOpen, Trash2, Pencil, Download, RefreshCw, Cloud} from 'lucide-react';
import {deckSize} from '../cards';
import {deckText} from '../deck';
import type {Config} from '../engine';
import {readSavedDecks, sameDeck, snapshotDeck, type SavedDeck} from '../savedDecks';
import {cloudDeckName, cloudNameKey, type CloudDeck} from '../cloud/model';
import {useCloudDecks} from '../cloud/useCloudDecks';
import {Button} from './ui/button';

export function CloudSavedDecks({uid, verifiedGoogle, config, setConfig, running}: {uid: string; verifiedGoogle: boolean; config: Config; setConfig: (c: Config) => void; running: boolean}) {
  const cloud = useCloudDecks(uid, verifiedGoogle);
  // Pin the version selected/loaded by the user. A newer subscription must NOT
  // silently advance the expected CAS revision for an old working draft.
  const [selection, setSelection] = useState<{uid: string; deck: CloudDeck} | null>(null);
  const [name, setName] = useState(''), [status, setStatus] = useState(''), [localError, setLocalError] = useState('');
  const [guests, setGuests] = useState<SavedDeck[]>([]), [guest, setGuest] = useState('');
  const chosen = selection?.uid === uid && cloud.decks.some(d => d.id === selection.deck.id) ? selection.deck : undefined;
  const latest = chosen && cloud.decks.find(d => d.id === chosen.id);
  const stale = latest && (latest.revision !== chosen?.revision || latest.generation !== chosen?.generation);
  const busy = running || cloud.status !== 'saved';
  const readBusy = running || cloud.status === 'saving' || cloud.status === 'permission' || cloud.status === 'not-enabled';
  let nameChanged = false;
  try { nameChanged = !!chosen && !!name.trim() && (cloudNameKey(name) !== cloudNameKey(chosen.name) || chosen.name !== cloudDeckName(chosen.name)); } catch { /* Invalid proposed names never enable rename. */ }
  const draftUnsaved = !chosen || !sameDeck(chosen.deck, config);
  const exportDraft = () => {
    const url = URL.createObjectURL(new Blob([`${deckText(config)}\n# Grand Line Lab strategy: ${JSON.stringify(snapshotDeck(config))}\n`], {type: 'text/plain'}));
    const a = document.createElement('a'); a.href = url; a.download = 'grand-line-lab-working-draft.txt'; a.click(); URL.revokeObjectURL(url);
  };
  const exportSaved = () => {
    if (!chosen) return;
    const url = URL.createObjectURL(new Blob([`# ${chosen.name}\n${deckText(chosen.deck)}\n# Grand Line Lab strategy: ${JSON.stringify(chosen.deck)}\n`], {type: 'text/plain'}));
    const a = document.createElement('a'); a.href = url; a.download = `${chosen.name.replace(/[^a-zA-Z0-9_-]/g, '-') || 'deck'}.txt`; a.click(); URL.revokeObjectURL(url);
  };
  const saveNew = async (source = config, proposed = name) => {
    setStatus(''); setLocalError('');
    try {
      const value = cloudDeckName(proposed);
      const id = await cloud.run(repo => repo.create(value, source));
      if (id) {setName(value); setSelection(null); setStatus(`Saved “${value}” to this account. Select it from the latest list to load or edit.`);}
    } catch (e) {setLocalError(e instanceof Error ? e.message : 'Invalid deck.');}
  };
  const update = async () => {
    if (!chosen || !window.confirm(`Replace “${chosen.name}” with this draft? Conflicting versions will be rejected.`)) return;
    setStatus('');
    const success = await cloud.run(async repo => {await repo.update(chosen, config); return true;});
    if (success) {setSelection({uid, deck: {...chosen, deck: snapshotDeck(config), revision: chosen.revision + 1}}); setStatus('Cloud update acknowledged.');}
  };
  const rename = async () => {
    if (!chosen || !nameChanged) return; setStatus('');
    const id = await cloud.run(repo => repo.rename(chosen, name));
    if (id) {setSelection(null); setStatus('Cloud rename acknowledged. Select the renamed deck from the latest list.');}
  };
  const remove = async () => {
    if (!chosen || !window.confirm(`Delete account deck “${chosen.name}”? The UID-local working draft is retained separately; this deletes the named cloud version only.`)) return;
    setStatus(''); const success = await cloud.run(async repo => {await repo.remove(chosen); return true;});
    if (success) {setSelection(null); setName(''); setStatus('Cloud deletion acknowledged.');}
  };
  const load = () => {
    if (!chosen) return;
    if (!sameDeck(chosen.deck, config) && !window.confirm(`Load “${chosen.name}” and replace this session draft?`)) return;
    setConfig(structuredClone(chosen.deck)); setStatus(`Loaded “${chosen.name}”, revision ${chosen.revision}.`);
  };
  const readGuests = () => {
    try {setGuests(readSavedDecks()); setLocalError('');}
    catch {setGuests([]); setLocalError('Guest lists could not be read. Existing local data was not changed.');}
  };
  return <section className="panel p-5 mt-6 mb-4" aria-label="Account saved decks">
    <div className="flex flex-wrap justify-between gap-3"><div><h2 className="font-display font-bold text-lg flex gap-2 items-center"><Cloud size={18}/>Account saved decks <span className="text-xs text-slate-400">{cloud.decks.length} saved</span></h2><p className="field-note mt-1">Private to your immutable Firebase UID. No sharing or master bypass. Working drafts auto-save locally under this UID, separately from guest data. Named cloud decks require an explicit save; no draft is uploaded automatically.</p></div>
      <Button size="sm" variant="ghost" disabled={cloud.status === 'saving'} onClick={() => {setSelection(null); setStatus(''); setLocalError(''); cloud.refresh();}}><RefreshCw size={13}/>Reload saved decks</Button></div>
    <p role="status" className="text-xs text-slate-600 mt-3">Cloud: {cloud.status === 'saved' ? 'Saved / up to date (server acknowledged)' : cloud.status === 'saving' ? 'Saving… waiting for server acknowledgement' : cloud.status === 'loading' ? 'Loading / waiting for server; cached writes are not confirmed' : cloud.status === 'not-enabled' ? 'Not enabled' : cloud.status === 'permission' ? 'Permission denied / verified Google required' : 'Error — reload before retrying'}</p>
    {cloud.error && <p role="alert" className="text-xs text-red-700 mt-2">{cloud.error}</p>}
    {(cloud.warnings ?? []).map(warning => <p key={warning} role="alert" className="text-xs text-amber-800 mt-2">{warning}</p>)}
    <p role={cloud.status === 'permission' ? 'alert' : 'status'} className="text-xs text-amber-800 mt-2">{cloud.status !== 'saved' || draftUnsaved || stale ? 'Working draft is local-only / not confirmed saved to cloud. Local storage is device-specific, not encrypted, and can be cleared; export a backup.' : 'Working draft matches the selected acknowledged cloud version.'}</p>
    <div className="grid md:grid-cols-2 gap-4 mt-4">
      <label className="control-label">Account saved deck<select disabled={readBusy} value={chosen?.id ?? ''} onChange={e => {const deck = cloud.decks.find(d => d.id === e.target.value); setSelection(deck ? {uid, deck} : null); setName(deck?.name ?? ''); setStatus('');}}><option value="">Choose an account list…</option>{cloud.decks.map(d => <option key={d.id} value={d.id}>{d.name} · {deckSize(d.deck.counts)} cards · revision {d.revision}</option>)}</select></label>
      <label className="control-label">Account deck name<input className="block w-full mt-2 border border-stone-200 rounded-xl h-11 px-3 text-sm" maxLength={80} value={name} disabled={busy} onChange={e => setName(e.target.value)}/></label>
    </div>
    <div className="flex flex-wrap gap-2 mt-4">
      <Button size="sm" disabled={busy || !name.trim()} onClick={() => void saveNew()}><Save size={14}/>Save as new deck</Button>
      <Button size="sm" variant="outline" disabled={readBusy || !chosen} onClick={load}><FolderOpen size={14}/>Load deck</Button>
      <Button size="sm" variant="outline" disabled={busy || !chosen || !!stale} onClick={() => void update()}><Save size={14}/>Update saved deck</Button>
      <Button size="sm" variant="outline" disabled={busy || !chosen || !!stale || !nameChanged} onClick={() => void rename()}><Pencil size={14}/>Rename</Button>
      <Button size="sm" variant="outline" disabled={!chosen} onClick={exportSaved}><Download size={14}/>Export saved list</Button>
      <Button size="sm" variant="ghost" disabled={busy || !chosen || !!stale} onClick={() => void remove()}><Trash2 size={14}/>Delete saved deck</Button>
      <Button size="sm" variant="outline" onClick={exportDraft}><Download size={14}/>Export working draft</Button>
    </div>
    {chosen && !nameChanged && <p className="field-note mt-2">Name unchanged: use Update saved deck to save draft changes. Rename never saves the working draft.</p>}
    {stale && <p role="alert" className="text-xs text-amber-800 mt-3">Selected version changed on another device. Reload saved decks and explicitly select/load the latest version before updating, renaming or deleting.</p>}
    {status && <p role="status" className="text-xs text-emerald-700 mt-3">{status}</p>}
    {localError && <p role="alert" className="text-xs text-red-700 mt-3">{localError}</p>}
    <details className="mt-4 text-sm"><summary>Copy a guest local deck into this account (explicit only)</summary>
      <p className="field-note mt-2">Nothing is uploaded on sign-in. Reload the browser-local lists, choose one, enter a new account deck name above, and confirm a separate cloud copy. Guest originals are never overwritten or deleted.</p>
      <Button size="sm" variant="ghost" onClick={readGuests}>Read guest lists</Button>
      <label className="control-label">Guest list to copy<select value={guest} onChange={e => setGuest(e.target.value)}><option value="">Choose a guest list…</option>{guests.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <Button size="sm" variant="outline" disabled={busy || !guest || !name.trim()} onClick={() => {const source = guests.find(d => d.id === guest); if (source && window.confirm(`Copy guest “${source.name}” to this account as “${name}”?`)) void saveNew(source.deck);}}>Copy guest deck to account</Button>
    </details>
  </section>;
}
