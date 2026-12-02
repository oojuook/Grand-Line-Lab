import {byId,getCard,leaderFor,maxCopies,targetIds,type Card} from './cards';
import {migrateDeck} from './deckSnapshot';
import {defaultConfig,effectiveKeepRule,type Config} from './engine';
export const STORAGE_KEY='draw-lab-deck-v2';
export function deckText(c:Config){return [`1 ${c.leader||'OP09-042'}`,...Object.entries(c.counts).filter(([,n])=>n>0).map(([id,n])=>`${n} ${id}`)].join('\n');}
export function parseDeck(text:string,currentLeader='OP09-042'){
 const counts:Record<string,number>={};let leader=currentLeader,leaderSeen=false;
 const errors:string[]=[];
 for(const [i,line] of text.split(/\r?\n/).entries()){
  const clean=line.replace(/#.*/,'').trim();if(!clean)continue;
  const match=clean.match(/^(?:(\d+)\s*x?\s*)?((?:OP|ST|EB|PRB)\d{2}-\d{3}|P-\d{3})(?:\s*x?\s*(\d+))?$/i);
  if(!match){errors.push(`Line ${i+1}: use “4 OP09-056” or “OP09-056 x4”.`);continue;}
  if(match[1]&&match[3]&&Number(match[1])!==Number(match[3])){errors.push(`Line ${i+1}: conflicting quantities before and after the card ID.`);continue;}
  const id=match[2].toUpperCase(),qty=Number(match[1]||match[3]||1),card=getCard(id);
  if(!card){errors.push(`Line ${i+1}: ${id} is not in this catalog.`);continue;}
  if(card.kind==='Leader'){if(qty!==1||leaderSeen)errors.push(`Line ${i+1}: include one Leader, once.`);else{leader=id;leaderSeen=true;}}
  else{counts[id]=(counts[id]||0)+qty;if(qty<1||counts[id]>maxCopies(card))errors.push(`Line ${i+1}: ${id} exceeds its ${maxCopies(card)}-copy limit.`);}
 }
 if(!Object.keys(counts).length)errors.push('Add at least one main-deck card.');
 if(errors.length)throw new Error(errors.slice(0,6).join('\n'));
 return{counts,leader};
}
export function readDraft():Config{
 try{const raw=localStorage.getItem(STORAGE_KEY);if(!raw)return structuredClone(defaultConfig);const draft=JSON.parse(raw);
  if(!draft||!getCard(draft.leader)||byId[draft.leader].kind!=='Leader'||!draft.counts||typeof draft.counts!=='object'||Array.isArray(draft.counts))throw new Error('Invalid draft');
  for(const [id,n] of Object.entries(draft.counts)){const card=getCard(id);if(!card||card.kind==='Leader'||typeof n!=='number'||!Number.isInteger(n)||n<0||n>maxCopies(card))throw new Error('Invalid count');}
  const target=typeof draft.target==='string'&&(draft.target==='alvida-any'||getCard(draft.target)?.kind!=='Leader'&&getCard(draft.target))?draft.target:defaultConfig.target;
  const mode=draft.mode==='search'?'search':'natural';
  const keepRule=effectiveKeepRule({keepRule:draft.keepRule});
  const rawKeepCardIds:unknown[]=Array.isArray(draft.keepCardIds)?draft.keepCardIds:[];
  const keepCardIds=[...new Set(rawKeepCardIds.filter((id):id is string=>typeof id==='string'&&Boolean(getCard(id))&&getCard(id)?.kind!=='Leader'&&!targetIds(target).includes(id)))];
  return migrateDeck({...structuredClone(defaultConfig),...draft,leader:draft.leader,counts:draft.counts,target,mode,reserveLeader:typeof draft.reserveLeader==='boolean'?draft.reserveLeader:defaultConfig.reserveLeader,keepRule,keepSearchers:Number.isInteger(draft.keepSearchers)&&draft.keepSearchers>=1&&draft.keepSearchers<=5?draft.keepSearchers:2,keepCardIds});
 }catch{return structuredClone(defaultConfig);}
}
export function findCards(list:Card[],query:string){const q=query.toLowerCase().replace(/[^a-z0-9]/g,'');if(!q)return list;return list.filter(c=>`${c.id} ${c.name} ${c.types?.join(' ')} ${c.effect||''}`.toLowerCase().replace(/[^a-z0-9]/g,'').includes(q));}
export const lifeCount=(c:Config)=>leaderFor(c.leader)?.life??5;
