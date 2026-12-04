import {ArrowUpRight,Download,FlaskConical,Info,CheckCircle2} from 'lucide-react';
import {byId} from '../cards';
import {donAt,effectiveKeepRule,goalTurn,sameExperiment,type Config} from '../engine';
import type {SimResult} from '../api';
import {Button} from './ui/button';
export const percent=(p:number)=>`${(p*100).toFixed(2)}%`;
export const targetName=(id:string)=>id==='alvida-any'?'either Alvida':byId[id]?.name||'your target';
// Every figure here comes from the entitled server response (including the exact
// reference); nothing is recomputed or inferred in the browser.
export function Results({result,config,running}:{result:SimResult|null;config:Config;running:boolean}){
 const c=result?.config||config,goal=goalTurn(c),p=result?result.hits[goal-1]/result.n:null;
 const baseline=result?.exact??null;const stale=!!result&&!sameExperiment(result.config,config);const keepRule=effectiveKeepRule(c);
 const exportResult=()=>{if(!result)return;const content=['turn,total_don,target_in_hand,total_games,probability',...Array.from({length:goal},(_,i)=>[i+1,donAt(i+1,c.order),result.hits[i],result.n,result.hits[i]/result.n].join(','))].join('\n');const url=URL.createObjectURL(new Blob([`# Grand Line Lab settings: ${JSON.stringify(c)}\n${content}`],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download='grand-line-lab-results.csv';a.click();URL.revokeObjectURL(url);};
 return <div className="space-y-5">
  <section className="result-card p-6 md:p-8" aria-labelledby="result-title">
   <div className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 text-xs uppercase tracking-widest font-semibold text-slate-300"><FlaskConical size={15}/>{result?'Simulation result':'Ready when you are'}</span><span className="rounded-full bg-white/10 px-3 py-1 text-xs">{c.mode==='natural'?'Natural draws':'Search-assisted'}</span></div>
   {stale&&<p role="status" className="mt-4 rounded-lg bg-amber-200/10 p-3 text-sm text-amber-200">Settings changed. Run again to update these results.</p>}
   <h2 id="result-title" className="mt-6 text-lg text-slate-200">Chance of {targetName(c.target)} in hand by your turn {goal}</h2>
   <div className="flex flex-wrap items-end gap-4 mt-2"><strong className="result-number font-display">{p===null?'—':percent(p)}</strong><span className="pb-3 text-sm text-slate-300">{p===null?'Run your first experiment':`${result!.hits[goal-1].toLocaleString()} successful games`}</span></div>
   <div className="result-meter mt-5"><span style={{width:`${p===null?0:p*100}%`}}/></div>
   <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mt-6 border-t border-white/10 pt-5"><div><small className="text-slate-400">Games simulated</small><p className="mt-1 font-semibold">{result?result.n.toLocaleString():'Not run yet'}</p></div><div><small className="text-slate-400">95% sampling interval</small><p className="mt-1 font-semibold">{result?`${percent(result.interval[0])}–${percent(result.interval[1])}`:'—'}</p></div><div><small className="text-slate-400">Checkpoint</small><p className="mt-1 font-semibold">{donAt(goal,c.order)} DON · {c.phase==='main'?'after actions':'after draw'}</p></div></div>
   <p className="text-xs text-slate-400 mt-5 leading-relaxed">{running?'Simulation is running on the server. Any previous result stays visible until the new run finishes.':'“Success” means at least one target is in your hand at the checkpoint, not a win or a guaranteed play.'}</p>
  </section>
  <div className="grid sm:grid-cols-2 gap-4">
   <section className="panel p-5"><div className="flex justify-between items-start"><span className="text-sm text-slate-500">Exact natural-draw reference</span><ArrowUpRight size={17} className="text-accent"/></div><p className="font-display text-3xl font-bold mt-3">{baseline===null?'—':percent(baseline)}</p><p className="field-note mt-2">{baseline===null?'Returned with a completed run only. No reference is computed in the browser.':!c.mulligan?'Opening hand + normal draws, no mulligan. No searches or Stage draws.':keepRule==='combinations'?'Exact multivariate hypergeometric reference for target override and OR-of-AND combinations, including overlapping predicates and duplicate copies. Kept target-absent hands draw from 45 remaining cards; failed groups redraw all 50. No gameplay effects or action priority are included.':keepRule==='searchers'?`Exact reference for the target-or-≥${c.keepSearchers}-built-in-keep-card rule, including Stage and custom always-keep cards. Kept hands then draw from 45 remaining cards; redrawn hands reset to a full 50-card shuffle.`:`Opening hand + normal draws with target-focused mulligan. No searches or Stage draws.`}</p></section>
   <section className="panel p-5"><div className="flex gap-2 items-center text-sm text-slate-500"><CheckCircle2 size={16}/>Opening-hand redraws</div><p className="font-display text-3xl font-bold mt-3">{result?percent(result.mulligans/result.n):'—'}</p><p className="field-note mt-2">{result?`${result.mulligans.toLocaleString()} games used the one allowed full-hand mulligan under the ${effectiveKeepRule(result.config)==='combinations'?'target-missing condition groups':effectiveKeepRule(result.config)==='searchers'?'card-count keep rule':'target keep rule'}.`:'Actual mulligan frequency appears after a run.'}</p></section>
  </div>
  <section className="panel p-6"><div className="flex flex-wrap justify-between items-center gap-3"><div><h3 className="font-display font-bold text-lg">Your path to the target</h3><p className="field-note mt-1">Chance in hand at each own-turn checkpoint</p></div><Button variant="outline" size="sm" disabled={!result} onClick={exportResult}><Download size={14}/>Export CSV</Button></div>
   <div className="space-y-4 mt-6">{Array.from({length:goal},(_,i)=>{const value=result?result.hits[i]/result.n:null;return <div key={i} className="grid grid-cols-12 items-center gap-3"><div className="col-span-3 text-sm font-semibold">Turn {i+1}<small className="block text-xs text-slate-400 font-normal">{donAt(i+1,c.order)} DON</small></div><div className="col-span-7 rounded-full h-3 bg-stone-100 overflow-hidden"><div className="h-full bg-accent rounded-full transition-all" style={{width:`${value===null?0:value*100}%`}}/></div><div className="col-span-2 text-right text-sm tabular-nums font-semibold">{value===null?'—':`${(value*100).toFixed(1)}%`}</div></div>;})}</div>
   {!result&&<p className="mt-5 rounded-xl bg-stone-50 p-3 text-sm text-slate-500">No sample data is shown. Choose your settings and run a simulation.</p>}
   <p className="field-note flex gap-2 mt-5"><Info size={14} className="flex-shrink-0 mt-0.5"/>With an after-draw checkpoint, earlier turns still include supported Main Phase actions. Only the final turn stops before them.</p>
  </section>
  {result&&<p className="field-note">Run <b>{result.runId}</b> · seeds stay on the server · detailed trial replay follows below.</p>}
 </div>;
}
