import {ArrowUp, ArrowDown} from 'lucide-react';
import {getCard} from '../cards';
import {actionPriority} from '../strategies';
import type {Config} from '../engine';
import {Button} from './ui/button';
export function ActionPriorityEditor({config, set}: {config: Config; set: (patch: Partial<Config>) => void}) {
  const order = actionPriority(config.actionPriority);
  const move = (index: number, delta: number) => {
    const next = [...order]; [next[index], next[index + delta]] = [next[index + delta], next[index]];
    set({actionPriority: next});
  };
  return <div className="rounded-xl border border-stone-200 p-3" role="group" aria-label="Supported action priority">
    <h3 className="control-label">Supported action priority</h3>
    <p className="field-note mt-1">First eligible action wins; Stage placement and its once-per-refresh activation follow this order. Target in hand stops all actions. Only these four effects are simulated; this is not an all-card-effects engine.</p>
    <ol className="mt-3 space-y-2">{order.map((id, i) => <li key={id} className="flex gap-2 items-center text-xs">
      <span className="flex-1">{i + 1}. {getCard(id)?.name} · {id}</span>
      <Button size="sm" variant="ghost" aria-label={`Move ${id} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14}/></Button>
      <Button size="sm" variant="ghost" aria-label={`Move ${id} down`} disabled={i === 3} onClick={() => move(i, 1)}><ArrowDown size={14}/></Button>
    </li>)}</ol>
    {config.mode === 'natural' && <p className="field-note">Saved with this deck; unused in natural-only mode. The exact draw-only baseline is independent of action priority.</p>}
  </div>;
}
