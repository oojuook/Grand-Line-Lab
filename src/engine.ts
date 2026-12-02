import {byId,deckSize,targetCount,targetIds,type Card,originalCounts,leaderFor,compatible,getCard,maxCopies} from './cards';
import {actionPriority, keepGroups, combinationReview, combinationRedrawProbability, validActionPriority, validKeepGroups, type KeepGroup} from './strategies';
export type KeepRule='target'|'searchers'|'combinations';
export type Config={keepGroups?:KeepGroup[];actionPriority?:string[];randomSeed?:boolean;leader?:string;target:string;counts:Record<string,number>;order:'first'|'second';endpoint:'turn'|'don';turn:number;don:number;mulligan:boolean;keepRule:KeepRule;keepSearchers:number;keepCardIds:string[];mode:'natural'|'search';phase:'draw'|'main';reserveLeader:boolean;runs:number;seed:number;extraDraws:number};
export const defaultConfig:Config={keepGroups:keepGroups(undefined),actionPriority:actionPriority(undefined),randomSeed:true,leader:'OP09-042',target:'EB05-021',counts:{...originalCounts},order:'first',endpoint:'turn',turn:3,don:5,mulligan:true,keepRule:'target',keepSearchers:2,keepCardIds:[],mode:'search',phase:'main',reserveLeader:true,runs:10000,seed:314159,extraDraws:0};
export type ReplayState={hand:string[];deck:string[];life:string[];field:string[];trash:string[];stage:string|null;donTotal:number;donAvailable:number;stageRested:boolean;phase:string;targetInHand:boolean};
export type Step={turn:number;label:string;detail:string;state?:ReplayState;revealed?:string[]};
export type Trial={hits:boolean[];ready:boolean[];mulligan:boolean;opening:string[];initialSearchers:number;initialKeepCards:number;initialCustomKeepCards:number;life:string[];steps:Step[];finalHand:string[]};
export type Result={config:Config;n:number;hits:number[];ready:number[];mulligans:number;interval:[number,number];sample:Trial[];elapsed:number;trialSeeds?:Uint32Array};
export function donAt(turn:number,order:Config['order']){return Math.min(10,order==='first'?2*turn-1:2*turn);}
export function goalTurn(config:Config){if(config.endpoint==='turn')return config.turn;for(let t=1;t<=6;t++)if(donAt(t,config.order)>=config.don)return t;return 6;}
export function drawsAt(turn:number,order:Config['order']){return order==='first'?turn-1:turn;}
export function missProbability(total:number,copies:number,draws:number){let p=1;for(let i=0;i<draws;i++)p*=Math.max(0,total-copies-i)/(total-i);return p;}
export function effectiveKeepRule(c:Pick<Config,'keepRule'>):KeepRule{return c.keepRule==='combinations'?'combinations':c.keepRule==='searchers'?'searchers':'target';}
// Cards that count toward the threshold keep rule: the three supported searchers,
// Emptee Bluffs Island (Stage) and any custom cards the user chooses. Target copies
// are handled separately and never double-counted as keep cards.
// Only these four printings are implemented as automatic keep cards. Keying on IDs
// prevents another future Stage/search action from silently changing this rule.
export const BUILTIN_KEEP_CARD_IDS=['OP09-056','OP09-057','EB02-031','OP09-060'] as const;
export function isBuiltinKeepCard(id:string){return BUILTIN_KEEP_CARD_IDS.includes(id as typeof BUILTIN_KEEP_CARD_IDS[number]);}
export function isKeepCard(c:Pick<Config,'keepCardIds'|'target'>,id:string){const card=getCard(id);return card!==undefined&&!targetIds(c.target).includes(id)&&(isBuiltinKeepCard(id)||c.keepCardIds.includes(id));}
export function choose(n:number,k:number){if(k<0||k>n)return 0;let value=1;for(let i=1;i<=k;i++)value=value*(n-k+i)/i;return value;}
// A threshold-kept hand without the target still has to draw it from the 45-card remainder.
export function exactNatural(config:Config,turn=goalTurn(config)){
 const copies=targetCount(config.target,config.counts),n=Math.min(50,5+drawsAt(turn,config.order)+turn*config.extraDraws);
 const hitOpening=1-missProbability(50,copies,5),redrawSuccess=1-missProbability(50,copies,n);
 if(!config.mulligan)return redrawSuccess;
 if(effectiveKeepRule(config)==='target')return hitOpening+(1-hitOpening)*redrawSuccess;
 if(effectiveKeepRule(config)==='combinations'){
  const redrawProbability=combinationRedrawProbability(config.counts,config.target,keepGroups(config.keepGroups));
  const keptProbability=missProbability(50,copies,5)-redrawProbability;
  return hitOpening+keptProbability*(1-missProbability(45,copies,n-5))+redrawProbability*redrawSuccess;
 }
 const targetIdsForKeep=new Set(targetIds(config.target));
 const deckIds=deckFor(config.counts).filter(id=>!targetIdsForKeep.has(id));
 const builtinKeepCopies=deckIds.filter(isBuiltinKeepCard).length;
 const customKeepCopies=deckIds.filter(id=>config.keepCardIds.includes(id)&&!isBuiltinKeepCard(id)).length;
 const fillerCopies=50-copies-builtinKeepCopies-customKeepCopies;let notKept=0;
 // Custom keep cards are keep-if-present anchors. Redraws therefore require zero
 // custom cards and fewer than the threshold of built-in searcher/Stage cards.
 for(let keepCards=0;keepCards<config.keepSearchers;keepCards++)notKept+=choose(builtinKeepCopies,keepCards)*choose(fillerCopies,5-keepCards);
 const notKeptProbability=notKept/choose(50,5),noTargetProbability=missProbability(50,copies,5);
 const keptWithoutTargetProbability=noTargetProbability-notKeptProbability;
 const laterDraws=n-5,keptHandSuccess=1-missProbability(45,copies,laterDraws);
 return hitOpening+keptWithoutTargetProbability*keptHandSuccess+notKeptProbability*redrawSuccess;
}
export function wilson(hits:number,n:number):[number,number]{if(n===0)return[0,1];const z=1.95996398454,p=hits/n,den=1+z*z/n;const center=(p+z*z/(2*n))/den,margin=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/den;return[Math.max(0,center-margin),Math.min(1,center+margin)];}
export function seededRandom(seed:number){let a=seed>>>0;const rng=()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};rng.state=()=>a;return rng;}
export function shuffle<T>(items:T[],rng:()=>number){for(let i=items.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[items[i],items[j]]=[items[j],items[i]];}return items;}
export function deckFor(counts:Record<string,number>){return Object.entries(counts).flatMap(([id,count])=>Array.from({length:count},()=>id));}
export function eligible(card:Card,action:Card['action']){if(action==='searchHope')return card.cost>=4;if(action==='searchGuild')return card.crossGuild;if(action==='searchMr3')return(card.crossGuild||card.baroque)&&card.name.replace(/\W/g,'').toLowerCase()!=='mr3galdino';return false;}
export function configError(c:Config){
 if(!['natural','search'].includes(c.mode)||!['first','second'].includes(c.order)||!['turn','don'].includes(c.endpoint)||!['draw','main'].includes(c.phase)||!['target','searchers','combinations'].includes(c.keepRule))return'Invalid simulation settings.';
 if(c.keepGroups!==undefined&&!validKeepGroups(c.keepGroups))return'Choose 1–3 combination groups, 1–3 conditions each (6 total maximum), valid catalog IDs and minimums 1–5.';
 if(c.actionPriority!==undefined&&!validActionPriority(c.actionPriority))return'Action priority must contain each of the four supported actions exactly once.';
 if(!targetIds(c.target).every(id=>getCard(id)&&byId[id].kind!=='Leader'))return'Choose a target card from this deck.';
 const leader=leaderFor(c.leader);if(!leader||leader.kind!=='Leader')return'Choose a valid Leader card.';
 if(deckSize(c.counts)!==50)return'Your main deck must contain exactly 50 cards.';
 if(Object.entries(c.counts).some(([id,n])=>!getCard(id)||byId[id].kind==='Leader'))return'Only catalog Character, Event and Stage cards belong in the main deck.';
 if(Object.entries(c.counts).some(([id,n])=>!Number.isInteger(n)||n<0||n>maxCopies(byId[id])))return'Card quantities must be whole numbers within the printed copy limit (normally 0 to 4).';
 if(!targetCount(c.target,c.counts))return'Add at least one copy of the target card to your deck.';
 if(Object.keys(c.counts).some(id=>c.counts[id]>0&&!compatible(byId[id],c.leader)))return'Every main-deck card must share a color with your Leader. Remove incompatible cards or choose another Leader.';
 if(!Number.isInteger(c.runs)||c.runs<100||c.runs>1000000)return'Choose 100–1,000,000 simulations.';
 if(!Number.isInteger(c.seed)||c.seed<0||c.seed>4294967295)return'Use a seed from 0 to 4,294,967,295.';
 if(!Number.isInteger(c.turn)||c.turn<1||c.turn>6)return'Choose your turn 1–6.';
 if(!Number.isInteger(c.don)||c.don<1||c.don>10)return'Choose a DON milestone from 1 to 10.';
 if(!Number.isInteger(c.extraDraws)||c.extraDraws<0||c.extraDraws>3)return'Extra draws must be 0–3 each own turn.';
 if(!Number.isInteger(c.keepSearchers)||c.keepSearchers<1||c.keepSearchers>5)return'Choose a keep threshold from 1 to 5.';
 if(!Array.isArray(c.keepCardIds)||new Set(c.keepCardIds).size!==c.keepCardIds.length||c.keepCardIds.some(id=>typeof id!=='string'||!getCard(id)||byId[id].kind==='Leader'||targetIds(c.target).includes(id)))return'Choose valid custom keep cards from the catalog.';
 return'';
}
export function trial(c:Config,rng:()=>number,audit=false,maxTurns=6):Trial{
 let deck=shuffle(deckFor(c.counts),rng),hand=deck.splice(0,5),mulligan=false;
 const targets=new Set(targetIds(c.target));
 const hasTarget=()=>hand.some(id=>targets.has(id));
 const isSearcher=(id:string)=>!targets.has(id)&&['searchMr3','searchGuild','searchHope'].includes(byId[id].action||'');
 const openingSearchers=hand.filter(isSearcher).length;
 const openingKeepCards=hand.filter(id=>isKeepCard(c,id)).length;
 const openingCustomKeepCards=hand.filter(id=>!targets.has(id)&&c.keepCardIds.includes(id)&&!isBuiltinKeepCard(id)).length;
 const keepRule=effectiveKeepRule(c);
 const combination=combinationReview(keepGroups(c.keepGroups),hand);
 const keepOpening=hasTarget()||(keepRule==='combinations'?combination.matched:keepRule==='searchers'&&(openingKeepCards>=c.keepSearchers||openingCustomKeepCards>0));
 let life:string[]=[],stage=false,stageUsed=false,available=0,totalDon=0,phase='Setup';const field:string[]=[],trash:string[]=[],steps:Step[]=[],hits:boolean[]=[],ready:boolean[]=[];
 const goal=goalTurn(c);
 const log=(turn:number,label:string,detail:string,revealed?:string[])=>{if(audit)steps.push({turn,label,detail,revealed:revealed?[...revealed]:undefined,state:{hand:[...hand],deck:[...deck],life:[...life],field:[...field],trash:[...trash],stage:stage?'OP09-060':null,donTotal:totalDon,donAvailable:available,stageRested:stageUsed,phase,targetInHand:hasTarget()}});};
 log(0,'Shuffle & opening draw','Freshly shuffled all 50 cards, then drew 5.');
 const targetPresent=hasTarget();
 const keepNames=[...new Set(hand.filter(id=>isKeepCard(c,id)).map(id=>byId[id].name))];
 const customKeepNames=[...new Set(hand.filter(id=>!targets.has(id)&&c.keepCardIds.includes(id)&&!isBuiltinKeepCard(id)).map(id=>byId[id].name))];
 const keepSummary=`${openingKeepCards} qualifying keep ${openingKeepCards===1?'card':'cards'} in the opening five${keepNames.length?` (${keepNames.join(', ')})`:''}.`;
 const customSummary=customKeepNames.length?openingKeepCards>=c.keepSearchers?` Your selected keep ${customKeepNames.length===1?'card':'cards'} ${customKeepNames.join(', ')} ${customKeepNames.length===1?'is':'are'} also present.`:` Your selected keep ${customKeepNames.length===1?'card':'cards'} ${customKeepNames.join(', ')} ${customKeepNames.length===1?'is':'are'} present, so this hand is kept even if the built-in threshold is not met.`:'';
 const reviewDetail=!c.mulligan
  ?`${targetPresent?'Target present.':'Target absent.'} ${keepSummary} Mulligan is disabled, so this hand is kept.`
  :targetPresent
   ?`${keepSummary} Target present. Decision: keep this hand under the ${keepRule==='searchers'?`target-or-≥${c.keepSearchers}-built-in-keep-card/custom-keep-card`:'target'} rule.`
   :keepOpening
   ?`${keepSummary} Target absent.${customSummary||` But the ${c.keepSearchers}-card threshold is met.`} Decision: keep this hand and do not redraw.`
    :keepRule==='searchers'
     ?`${keepSummary} Target absent and fewer than ${c.keepSearchers} qualifying keep cards. Decision: return all five and take the one full-hand redraw.`
     :`${keepSummary} Target absent. Decision: return all five and take the one full-hand redraw.`;
 log(0,'Opening hand review',keepRule==='combinations'?`${combination.detail}. ${targetPresent?'Target present overrides conditions.': 'Target absent.'} Decision: ${!c.mulligan?'keep (mulligan disabled)':keepOpening?'keep this hand':'return all five and take the one full-hand redraw'}.`:reviewDetail);
 if(c.mulligan&&!keepOpening){deck=shuffle([...deck,...hand],rng);hand=deck.splice(0,5);mulligan=true;log(0,'Full-hand redraw','Returned all 5 cards, shuffled all 50, and drew a new opening hand.');}
 const opening=[...hand];life=deck.splice(0,leaderFor(c.leader)?.life??5);
 log(0,mulligan?'Full mulligan':'Opening hand',opening.map(id=>byId[id].name+' ('+id+')').join(', '));
 log(0,'Set hidden Life',`${life.length} Life cards set after the final opening hand. They remain unavailable.`);
 const priority=(id:string)=>{if(targets.has(id))return 10000;const card=byId[id];const rank:{[key:string]:number}={searchMr3:90,searchGuild:85,searchHope:75,stage:60,drawAlvida:50,drawMr3:45,drawMihawk:40,drawCrocodile:35,drawBigAlvida:30,drawMohjiCabaji:25};return(rank[card.action||'']||0)-card.cost;};
 const draw=(count:number,turn:number,label:string)=>{const taken=deck.splice(0,count);hand.push(...taken);log(turn,label,taken.map(id=>byId[id].name+' ('+id+')').join(', ')||'Deck empty');};
 const search=(source:Card,turn:number)=>{const top=deck.splice(0,4),revealed=[...top];const options=top.filter(id=>eligible(byId[id],source.action)).sort((a,b)=>priority(b)-priority(a));const chosen=options[0];if(chosen){hand.push(chosen);top.splice(top.indexOf(chosen),1);}deck.push(...top.sort((a,b)=>priority(a)-priority(b)));log(turn,source.name+' search',`${chosen?'Added '+byId[chosen].name+' ('+chosen+')':'No eligible hit'}; ${top.length} cards to bottom, not shuffled.`,revealed);};
 const play=(id:string,turn:number):void=>{const card=byId[id];const index=hand.indexOf(id);if(index<0)return;hand.splice(index,1);
 if(card.kind==='Character'){if(field.length>=5)trash.push(field.shift()!);field.push(id);}
 else if(card.kind==='Event')trash.push(id);
 else if(card.action==='stage')stage=true;
 log(turn,'Play '+card.name,id);
 if(card.action==='searchMr3'||card.action==='searchGuild'||card.action==='searchHope')search(card,turn);
 };
 for(let turn=1;turn<=maxTurns;turn++){
 totalDon=donAt(turn,c.order);available=totalDon;stageUsed=false;phase='Refresh / DON';
 log(turn,'Refresh & DON',`${totalDon} DON available; Stage refreshed. Display combines refresh and DON phases.`);
 phase='Draw';
 if(!(turn===1&&c.order==='first'))draw(1,turn,'Draw phase');
 else log(turn,'Skip first draw','The player going first does not draw on their first turn.');
 if(c.extraDraws)draw(c.extraDraws,turn,'Assumed extra draws (no DON cost)');
 phase=turn===goal&&c.phase==='draw'?'Draw checkpoint':'Main';
 const snapshot=()=>{hits.push(hasTarget());ready.push(hasTarget()&&available>=5&&hand.length>=2&&hand.some(id=>targets.has(id)&&byId[id].crossGuild&&byId[id].kind==='Character'));};
 const shouldAct=c.mode!=='natural'&&!(turn===goal&&c.phase==='draw');
 if(shouldAct&&!hasTarget()){
 for(let action=0;action<40&&!hasTarget();action++){
 const reserved=c.reserveLeader&&(c.leader||'OP09-042')==='OP09-042'&&donAt(turn,c.order)>=5?5:0;
 // Select the first ELIGIBLE action in the user permutation on every step.
 // Stage activation and placement use the same priority slot; never replace it.
 let acted=false;
 for(const id of actionPriority(c.actionPriority)){
  if(id==='OP09-060'&&stage&&leaderFor(c.leader)?.crossGuild&&!stageUsed&&hand.length>=2){
   const bottom=[...hand].sort((a,b)=>priority(a)-priority(b)).slice(0,2);bottom.forEach(id=>hand.splice(hand.indexOf(id),1));deck.push(...bottom);stageUsed=true;log(turn,'Emptee Bluffs Island',`Bottomed ${bottom.map(id=>byId[id].name).join(' + ')}; draw 2.`);draw(2,turn,'Stage draw');acted=true;break;
  }
  if(!hand.includes(id)||targets.has(id)||byId[id].cost>available-reserved)continue;
  if(id==='OP09-060'&&(stage||!leaderFor(c.leader)?.crossGuild||hand.length<2))continue;
  available-=byId[id].cost;play(id,turn);acted=true;break;
 }
 if(!acted)break;
 }
 }
 snapshot();log(turn,`Turn ${turn} checkpoint`,`${donAt(turn,c.order)} total DON; ${available} unspent; target ${hasTarget()?'in hand':'not in hand'}.`);
 }
 return{hits,ready,mulligan,opening,initialSearchers:openingSearchers,initialKeepCards:openingKeepCards,initialCustomKeepCards:openingCustomKeepCards,life,steps,finalHand:[...hand]};
}
export function simulate(c:Config):Result{const error=configError(c);if(error)throw new Error(error);const rng=seededRandom(c.seed),start=Date.now();const hits=Array(6).fill(0),ready=Array(6).fill(0),sample:Trial[]=[],trialSeeds=new Uint32Array(c.runs);let mulligans=0;for(let i=0;i<c.runs;i++){trialSeeds[i]=rng.state();const t=trial(c,rng,i<6,goalTurn(c));t.hits.forEach((yes,n)=>{if(yes)hits[n]++;});t.ready.forEach((yes,n)=>{if(yes)ready[n]++;});if(t.mulligan)mulligans++;if(i<6)sample.push(t);}return{config:structuredClone(c),n:c.runs,hits,ready,mulligans,interval:wilson(hits[goalTurn(c)-1],c.runs),sample,trialSeeds,elapsed:Date.now()-start};}
export function replayTrial(result:Result,index:number,maxTurns=goalTurn(result.config)):Trial{
 if(!Number.isInteger(index)||index<0||index>=result.n)throw new Error('Choose a trial number within this run.');
 if(!Number.isInteger(maxTurns)||maxTurns<goalTurn(result.config)||maxTurns>6)throw new Error('Replay must include the checkpoint and stop by own turn 6.');
 if(result.trialSeeds)return trial(result.config,seededRandom(result.trialSeeds[index]),true,maxTurns);
 const rng=seededRandom(result.config.seed);for(let i=0;i<index;i++)trial(result.config,rng,false,goalTurn(result.config));return trial(result.config,rng,true,maxTurns);
}
export function sameExperiment(a:Config,b:Config){return JSON.stringify({...a,seed:a.randomSeed?0:a.seed})===JSON.stringify({...b,seed:b.randomSeed?0:b.seed});}
