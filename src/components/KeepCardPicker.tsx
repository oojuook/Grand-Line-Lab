import {Plus,X} from 'lucide-react';
import {memo,useState} from 'react';
import {getCard,libraryCards,targetIds} from '../cards';
import {BUILTIN_KEEP_CARD_IDS,isBuiltinKeepCard,type Config} from '../engine';
import {Button} from './ui/button';
type Props={config:Config;set:(patch:Partial<Config>)=>void;disabled:boolean};
const nonLeaders=libraryCards.filter(card=>card.kind!=='Leader');
const builtInCount=BUILTIN_KEEP_CARD_IDS.length;
const KeepCardOptions=memo(function KeepCardOptions(){return <datalist id="keep-card-options">{nonLeaders.map(card=><option key={card.id} value={card.id}>{card.name}</option>)}</datalist>;});
export function KeepCardPicker({config:c,set,disabled}:Props){
 const [input,setInput]=useState(''),[error,setError]=useState('');
 const addCard=()=>{
  const value=input.trim();if(!value)return;
  const byNumber=getCard(value.toUpperCase());
  const byName=libraryCards.filter(card=>card.name.toLowerCase()===value.toLowerCase());
  if(!byNumber&&byName.length>1){setError(`Multiple printings are named “${value}”. Enter a card number instead.`);return;}
  const card=byNumber||byName[0];
  if(!card){setError(`“${value}” is not a card in this catalog. Enter a card number or exact card name.`);return;}
  if(card.kind==='Leader'){setError('Leaders cannot be opening-hand keep cards.');return;}
  if(targetIds(c.target).includes(card.id)){setError(`${card.name} is the selected target, which already keeps the opening hand.`);return;}
  if(isBuiltinKeepCard(card.id)){setError(`${card.name} is already included automatically as a built-in keep card.`);return;}
  if(c.keepCardIds.includes(card.id)){setError(`${card.name} is already selected as a custom keep card.`);return;}
  set({keepCardIds:[...c.keepCardIds,card.id]});setInput('');setError('');
 };
 const removeCard=(id:string)=>{set({keepCardIds:c.keepCardIds.filter(current=>current!==id)});setError('');};
 return <div className="space-y-2" role="group" aria-label="Custom keep cards">
  <div className="flex gap-2">
   <input className="h-10 flex-1 rounded-xl border border-stone-200 px-3 text-sm" list="keep-card-options" placeholder="Card number or exact name" value={input} disabled={disabled}
    onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addCard();}}} onChange={e=>{setInput(e.target.value);setError('');}} aria-label="Add a custom keep card"/>
   <KeepCardOptions/>
   <Button type="button" size="sm" variant="outline" disabled={disabled||!input.trim()} onClick={addCard}><Plus size={14}/>Add</Button>
  </div>
  {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
  <div className="flex flex-wrap gap-2">
   {c.keepCardIds.map(id=>{const card=getCard(id);if(!card)return null;const inDeck=(c.counts[id]||0)>0,isTarget=targetIds(c.target).includes(id),isBuiltin=isBuiltinKeepCard(id);return <span key={id} className={cn2(inDeck||isBuiltin)}>{card.name} <small>{id}{isTarget?' · target':isBuiltin?' · built-in':inDeck?'':' · 0 in deck'}</small><button type="button" disabled={disabled} onClick={()=>removeCard(id)} aria-label={`Remove ${card.name} (${id})`}><X size={13}/></button></span>;})}
   {!c.keepCardIds.length&&<p className="text-xs text-slate-400">Optional. Add a specific card to keep whenever it appears. Mr.3, Cross Guild, Hope and Emptee Bluffs Island already count toward the built-in threshold.</p>}
  </div>
  <p className="field-note">Any selected custom card keeps the hand by itself, even below the threshold. A custom card with zero copies in the deck never appears and therefore never counts. {builtInCount} built-in keep-card printings are included automatically.</p>
 </div>;
}
function cn2(inDeck:boolean){return `inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${inDeck?'bg-orange-50 text-orange-900':'bg-red-50 text-red-800'}`;}
