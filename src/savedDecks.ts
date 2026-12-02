import {getCard,maxCopies,targetIds} from './cards';
import {effectiveKeepRule,type Config} from './engine';
export const SAVED_DECKS_KEY='grand-line-lab-saved-decks-v1';
export type DeckSnapshot=Pick<Config,'leader'|'counts'|'target'|'mode'|'reserveLeader'|'keepRule'|'keepSearchers'|'keepCardIds'>;
const validKeepCard=(id:unknown,target:string)=>typeof id==='string'&&Boolean(getCard(id))&&getCard(id)?.kind!=='Leader'&&!targetIds(target).includes(id);
const sanitizeKeepCardIds=(value:unknown,target:string)=>Array.isArray(value)?[...new Set(value.filter((id):id is string=>validKeepCard(id,target)))]:[];
export type SavedDeck={id:string;name:string;updatedAt:string;deck:DeckSnapshot};
export const snapshotDeck=(c:DeckSnapshot):DeckSnapshot=>({leader:c.leader||'OP09-042',counts:Object.fromEntries(Object.entries(c.counts).filter(([,n])=>n>0)),target:c.target,mode:c.mode,reserveLeader:c.reserveLeader,keepRule:effectiveKeepRule(c),keepSearchers:Number.isInteger(c.keepSearchers)&&c.keepSearchers>=1&&c.keepSearchers<=5?c.keepSearchers:2,keepCardIds:sanitizeKeepCardIds(c.keepCardIds,c.target)});
export function sameDeck(a:DeckSnapshot,b:DeckSnapshot){const normalize=(c:DeckSnapshot)=>{const snapshot=snapshotDeck(c);return{...snapshot,keepCardIds:[...snapshot.keepCardIds].sort((a,b)=>a.localeCompare(b)),counts:Object.entries(c.counts).filter(([,n])=>n>0).sort(([a],[b])=>a.localeCompare(b))};};return JSON.stringify(normalize(a))===JSON.stringify(normalize(b));}
export function deckName(name:string){const value=name.trim();if(!value||value.length>80)throw new Error('Enter a deck name from 1 to 80 characters.');return value;}
export function parseSavedDecks(raw:string|null):SavedDeck[]{
 if(raw===null)return[];
 const list:unknown=JSON.parse(raw);if(!Array.isArray(list))throw new Error('Invalid saved deck collection.');
 const ids=new Set<string>(),names=new Set<string>(),normalized:SavedDeck[]=[];
 for(const item of list){
  if(!item||typeof item.id!=='string'||!item.id||ids.has(item.id)||typeof item.name!=='string'||deckName(item.name)!==item.name||names.has(item.name.toLowerCase())||typeof item.updatedAt!=='string'||!Number.isFinite(Date.parse(item.updatedAt)))throw new Error('Invalid saved deck details.');
  ids.add(item.id);names.add(item.name.toLowerCase());const d=item.deck;
  if(!d||getCard(d.leader)?.kind!=='Leader'||!d.counts||typeof d.counts!=='object'||Array.isArray(d.counts)||!['natural','search'].includes(d.mode)||typeof d.reserveLeader!=='boolean'||typeof d.target!=='string'||(d.target!=='alvida-any'&&(!getCard(d.target)||getCard(d.target)?.kind==='Leader')))throw new Error('Invalid saved deck.');
  // Saved-deck slots predate the keep-rule fields. Migrate missing values and drop
  // only unusable custom keep IDs rather than locking the entire collection.
  if(d.keepRule!==undefined&&!['target','searchers'].includes(d.keepRule))throw new Error('Invalid saved deck.');
  if(d.keepSearchers!==undefined&&(!Number.isInteger(d.keepSearchers)||d.keepSearchers<1||d.keepSearchers>5))throw new Error('Invalid saved deck.');
  const keepRule=effectiveKeepRule({keepRule:d.keepRule==='searchers'?'searchers':'target'});
  const keepSearchers=d.keepSearchers===undefined?2:d.keepSearchers;
  const keepCardIds=sanitizeKeepCardIds(d.keepCardIds,d.target);
  for(const [id,n] of Object.entries(d.counts)){const card=getCard(id);if(!card||card.kind==='Leader'||typeof n!=='number'||!Number.isInteger(n)||n<0||n>maxCopies(card))throw new Error('Invalid saved card quantities.');}
  normalized.push({id:item.id,name:item.name,updatedAt:item.updatedAt,deck:{leader:d.leader,counts:d.counts,target:d.target,mode:d.mode,reserveLeader:d.reserveLeader,keepRule,keepSearchers,keepCardIds}});
 }
 return normalized;
}
export function readSavedDecks(){return parseSavedDecks(localStorage.getItem(SAVED_DECKS_KEY));}
export function writeSavedDecks(decks:SavedDeck[],expected:SavedDeck[]){
 const current=readSavedDecks();if(JSON.stringify(current)!==JSON.stringify(expected))throw new Error('Saved decks changed in another tab. Reload saved decks before trying again.');
 parseSavedDecks(JSON.stringify(decks));localStorage.setItem(SAVED_DECKS_KEY,JSON.stringify(decks));
}
