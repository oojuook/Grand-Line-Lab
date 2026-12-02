import {getCard, libraryCards, selectedCards} from '../cards';
import {DEFAULT_KEEP_GROUPS, keepGroups, type KeepCondition} from '../strategies';
import type {Config} from '../engine';
import {Button} from './ui/button';

const nonLeaderCards = libraryCards.filter(card => card.kind !== 'Leader');

function preferredSpecificCardId(config: Config) {
  return selectedCards(config.counts).find(card => card.kind !== 'Leader')?.id ?? nonLeaderCards[0]?.id ?? '';
}

function optionLabel(id: string, copies: number) {
  const card = getCard(id);
  if (!card) return id;
  return `${card.name} · ${card.id}${copies > 0 ? ` · ${copies} in deck` : ''}`;
}

export function CombinationEditor({config, set}: {config: Config; set: (patch: Partial<Config>) => void}) {
  const groups = keepGroups(config.keepGroups), total = groups.flat().length;
  const deckCards = selectedCards(config.counts).filter(card => card.kind !== 'Leader');
  const deckIds = new Set(deckCards.map(card => card.id));
  const otherCards = nonLeaderCards.filter(card => !deckIds.has(card.id));
  const change = (g: number, i: number, patch: Partial<KeepCondition>) => {
    const next = structuredClone(groups); next[g][i] = {...next[g][i], ...patch};
    set({keepGroups: next});
  };
  const cardIdFor = (condition: KeepCondition) => condition.kind === 'card' && getCard(condition.cardId)?.kind !== 'Leader' ? condition.cardId : preferredSpecificCardId(config);
  const applyShortcut = () => set({keepGroups: [[{kind: 'card', cardId: 'OP09-060', min: 1}, {kind: 'searcher', cardId: '', min: 1}]]});
  const resetDefaultGroups = () => set({keepGroups: structuredClone(DEFAULT_KEEP_GROUPS)});
  return <div role="group" aria-label="Target-absent mulligan conditions" className="space-y-3">
    <p className="field-note">If the target is absent, keep the full opening hand only when any one group matches ALL of its conditions. Otherwise return all five cards and redraw once. Duplicate copies count. The legacy custom always-keep list applies only to the legacy card-count rule.</p>
    <div className="rounded-lg bg-stone-50 p-3 space-y-2">
      <div className="text-xs font-semibold text-slate-700">Quick shortcut</div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" type="button" onClick={applyShortcut}>Emptee Bluffs Island + 1 searcher</Button>
        <Button size="sm" variant="ghost" type="button" onClick={resetDefaultGroups}>Reset to any Stage + 1 searcher</Button>
      </div>
      <p className="field-note">The shortcut sets exact card OP09-060 ≥ 1 AND supported searcher ≥ 1. “Supported searcher” means only OP09-056, OP09-057 and EB02-031.</p>
    </div>
    {groups.map((group, g) => <div key={g} className="rounded-lg bg-stone-50 p-3 space-y-2">
      <div className="flex justify-between items-center text-xs font-semibold"><span>{g ? 'OR ' : ''}Group {g + 1} · ALL conditions</span><Button size="sm" variant="ghost" type="button" disabled={groups.length === 1} onClick={() => set({keepGroups: groups.filter((_, n) => n !== g)})} aria-label={`Remove group ${g + 1}`}>Remove group</Button></div>
      {group.map((condition, i) => <div key={i} className="border-t border-stone-200 pt-2 space-y-2">
        <label className="control-label">Group {g + 1} condition {i + 1}<select value={condition.kind} onChange={e => {
          const kind = e.target.value as KeepCondition['kind'];
          change(g, i, {kind, cardId: kind === 'card' ? cardIdFor(condition) : ''});
        }}>
          <option value="stage">Any catalog Stage</option><option value="searcher">Supported searcher ONLY: OP09-056 / OP09-057 / EB02-031</option><option value="card">Specific catalog card</option>
        </select></label>
        {condition.kind === 'card' && <label className="control-label">Group {g + 1} card {i + 1}<select value={cardIdFor(condition)} onChange={e => change(g, i, {cardId: e.target.value})}>
          {!!deckCards.length && <optgroup label="Cards in current deck">{deckCards.map(card => <option key={card.id} value={card.id}>{optionLabel(card.id, config.counts[card.id] || 0)}</option>)}</optgroup>}
          <optgroup label="Other catalog cards">{otherCards.map(card => <option key={card.id} value={card.id}>{optionLabel(card.id, config.counts[card.id] || 0)}</option>)}</optgroup>
        </select></label>}
        <label className="control-label">Group {g + 1} minimum {i + 1}<select value={condition.min} onChange={e => change(g, i, {min: Number(e.target.value)})}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>At least {n}</option>)}</select></label>
        <Button size="sm" variant="ghost" type="button" disabled={group.length === 1} aria-label={`Remove condition ${g + 1}.${i + 1}`} onClick={() => set({keepGroups: groups.map((row, n) => n === g ? row.filter((_, k) => k !== i) : row)})}>Remove condition</Button>
      </div>)}
      <Button size="sm" variant="outline" type="button" disabled={group.length >= 3 || total >= 6} aria-label={`Add condition to group ${g + 1}`} onClick={() => set({keepGroups: groups.map((row, n) => n === g ? [...row, {kind: 'stage', cardId: '', min: 1}] : row)})}>AND condition</Button>
    </div>)}
    <Button size="sm" variant="outline" type="button" disabled={groups.length >= 3 || total >= 6} onClick={() => set({keepGroups: [...groups, [{kind: 'stage', cardId: '', min: 1}]]})}>Add OR group</Button>
    <p className="field-note">Stage means every catalog Stage. For any other search card, choose its exact card entry here; its effect still is not simulated unless it is one of the supported printings above.</p>
  </div>;
}
