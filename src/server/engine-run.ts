// Server-only simulation engine. Never import this module from browser code:
// the Monte Carlo trial, run aggregation and deterministic replay must not ship
// in the client bundle. The browser keeps validation and rendering in ./engine;
// the exact reference lives in ./exact.
import {byId, leaderFor, targetIds, type Card} from '../cards';
import {actionPriority, combinationReview, keepGroups} from '../strategies';
import {configError, deckFor, donAt, effectiveKeepRule, goalTurn, isBuiltinKeepCard, isKeepCard, wilson, type Config, type Result, type Step, type Trial} from '../engine';

export function seededRandom(seed:number){let a=seed>>>0;const rng=()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return(((t^(t>>>14))>>>0)/4294967296);};rng.state=()=>a;return rng;}
export function shuffle<T>(items:T[],rng:()=>number){for(let i=items.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[items[i],items[j]]=[items[j],items[i]];}return items;}
export function eligible(card:Card,action:Card['action']){if(action==='searchHope')return card.cost>=4;if(action==='searchGuild')return card.crossGuild;if(action==='searchMr3')return(card.crossGuild||card.baroque)&&card.name.replace(/\W/g,'').toLowerCase()!=='mr3galdino';return false;}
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
// Deterministic replay of one trial from the stored run seed only. Used by the
// paid replay API; never ships to the browser.
export function trialFromSeed(config:Config,seed:number,maxTurns:number):Trial{
 if(!Number.isInteger(maxTurns)||maxTurns<goalTurn(config)||maxTurns>6)throw new Error('Replay must include the checkpoint and stop by own turn 6.');
 return trial(config,seededRandom(seed),true,maxTurns);
}
export function trialAtIndex(config:Config,seed:number,index:number,maxTurns:number):Trial{
 if(!Number.isInteger(index)||index<0)throw new Error('Choose a trial number within this run.');
 if(!Number.isInteger(maxTurns)||maxTurns<goalTurn(config)||maxTurns>6)throw new Error('Replay must include the checkpoint and stop by own turn 6.');
 const rng=seededRandom(seed);for(let i=0;i<index;i++)trial(config,rng,false,goalTurn(config));return trial(config,rng,true,maxTurns);
}
