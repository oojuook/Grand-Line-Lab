import {useState} from 'react';
import {getCard, libraryCards} from '../cards';
import {keepGroups, type KeepCondition} from '../strategies';
import type {Config} from '../engine';
import {Button} from './ui/button';
export function CombinationEditor({config, set}: {config: Config; set: (patch: Partial<Config>) => void}) {
  const groups = keepGroups(config.keepGroups), total = groups.flat().length;
  const [error, setError] = useState('');
  const change = (g: number, i: number, patch: Partial<KeepCondition>) => {
    const next = structuredClone(groups); next[g][i] = {...next[g][i], ...patch};
    set({keepGroups: next}); setError('');
  };
  return <div role="group" aria-label="Custom mulligan combinations" className="space-y-3">
    <p className="field-note">Keep if the target is present OR any group matches ALL its conditions. Duplicate copies count. Pick conditions before running; no per-trial prompts. Up to 3 groups, 3 conditions per group, 6 total. The prior always-keep list applies only to “Keep by card count”.</p>
    {groups.map((group, g) => <div key={g} className="rounded-lg bg-stone-50 p-3 space-y-2">
      <div className="flex justify-between items-center text-xs font-semibold"><span>{g ? 'OR ' : ''}Group {g + 1} · ALL conditions</span><Button size="sm" variant="ghost" disabled={groups.length === 1} onClick={() => set({keepGroups: groups.filter((_, n) => n !== g)})} aria-label={`Remove group ${g + 1}`}>Remove group</Button></div>
      {group.map((condition, i) => <div key={i} className="border-t border-stone-200 pt-2 space-y-2">
        <label className="control-label">Group {g + 1} condition {i + 1}<select value={condition.kind} onChange={e => change(g, i, {kind: e.target.value as KeepCondition['kind'], cardId: e.target.value === 'card' ? config.target === 'alvida-any' ? 'EB05-021' : config.target : ''})}>
          <option value="stage">Any catalog Stage</option><option value="searcher">Supported searcher: Mr.3 / Cross Guild / Hope ONLY</option><option value="card">Specific catalog card</option>
        </select></label>
        {condition.kind === 'card' && <label className="control-label">Group {g + 1} card {i + 1}<input key={condition.cardId} defaultValue={condition.cardId} list="combination-catalog" className="block w-full mt-2 border border-stone-200 rounded-lg p-2 text-xs" onBlur={e => {
          const value = e.target.value.trim(); const card = getCard(value.toUpperCase()) ?? libraryCards.find(c => c.name.toLowerCase() === value.toLowerCase() && libraryCards.filter(other => other.name.toLowerCase() === value.toLowerCase()).length === 1);
          if (!card || card.kind === 'Leader') {setError('Choose an exact non-Leader catalog ID (or a unique card name).'); e.target.value = condition.cardId;}
          else change(g, i, {cardId: card.id});
        }}/></label>}
        <label className="control-label">Group {g + 1} minimum {i + 1}<select value={condition.min} onChange={e => change(g, i, {min: Number(e.target.value)})}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>At least {n}</option>)}</select></label>
        <Button size="sm" variant="ghost" disabled={group.length === 1} aria-label={`Remove condition ${g + 1}.${i + 1}`} onClick={() => set({keepGroups: groups.map((row, n) => n === g ? row.filter((_, k) => k !== i) : row)})}>Remove condition</Button>
      </div>)}
      <Button size="sm" variant="outline" disabled={group.length >= 3 || total >= 6} aria-label={`Add condition to group ${g + 1}`} onClick={() => set({keepGroups: groups.map((row, n) => n === g ? [...row, {kind: 'stage', cardId: '', min: 1}] : row)})}>AND condition</Button>
    </div>)}
    <Button size="sm" variant="outline" disabled={groups.length >= 3 || total >= 6} onClick={() => set({keepGroups: [...groups, [{kind: 'stage', cardId: '', min: 1}]]})}>Add OR group</Button>
    <datalist id="combination-catalog">{libraryCards.filter(c => c.kind !== 'Leader').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</datalist>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    <p className="field-note">Stage means all catalog Stages. “Searcher” means only OP09-056, OP09-057 and EB02-031; choose an exact card ID for other search cards (their effects are not simulated).</p>
  </div>;
}
