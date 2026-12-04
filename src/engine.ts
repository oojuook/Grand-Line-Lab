import {byId,deckSize,targetCount,targetIds,originalCounts,leaderFor,compatible,getCard,maxCopies} from './cards';
import {actionPriority, keepGroups, combinationReview, validActionPriority, validKeepGroups, type KeepGroup} from './strategies';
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
export function wilson(hits:number,n:number):[number,number]{if(n===0)return[0,1];const z=1.95996398454,p=hits/n,den=1+z*z/n;const center=(p+z*z/(2*n))/den,margin=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/den;return[Math.max(0,center-margin),Math.min(1,center+margin)];}
export function deckFor(counts:Record<string,number>){return Object.entries(counts).flatMap(([id,count])=>Array.from({length:count},()=>id));}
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
export function sameExperiment(a:Config,b:Config){return JSON.stringify({...a,seed:a.randomSeed?0:a.seed})===JSON.stringify({...b,seed:b.randomSeed?0:b.seed});}
