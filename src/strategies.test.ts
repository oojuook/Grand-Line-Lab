import {describe,it,expect} from 'vitest';
import {defaultConfig,choose,missProbability,deckFor,type Config} from './engine';
import {exactNatural} from './server/exact';
import {trial,seededRandom} from './server/engine-run';
import {combinationReview,combinationRedrawProbability,conditionMatches,validKeepGroups,validActionPriority,DEFAULT_KEEP_GROUPS,DEFAULT_ACTION_PRIORITY,type KeepGroup} from './strategies';
import catalog from './data/catalog.json';
import {migrateDeck} from './deckSnapshot';
import {snapshotDeck} from './savedDecks';
const card = (cardId:string,min=1) => ({kind:'card' as const,cardId,min});
const stage = {kind:'stage' as const,cardId:'',min:1};
const searcher = {kind:'searcher' as const,cardId:'',min:1};
// Independent physical-card enumeration, not signature partitioning.
function brute(counts:Record<string,number>,target:string,groups:KeepGroup[]) {
 const deck=deckFor(counts); let failed=0;
 for(let a=0;a<deck.length-4;a++)for(let b=a+1;b<deck.length-3;b++)for(let c=b+1;c<deck.length-2;c++)for(let d=c+1;d<deck.length-1;d++)for(let e=d+1;e<deck.length;e++){
  const hand=[deck[a],deck[b],deck[c],deck[d],deck[e]];
  if(!hand.includes(target)&&!groups.some(g=>g.every(cond=>hand.filter(id=>conditionMatches(cond,id)).length>=cond.min)))failed++;
 }
 return failed/choose(50,5);
}
describe('custom combination semantics and exact reference',()=>{
 it('uses AND within a group and OR across groups; duplicate copies count',()=>{
 const groups=[[stage,{...searcher,min:2}],[card('OP09-048',2)]];
 expect(combinationReview(groups,['OP09-060','OP09-056']).matched).toBe(false);
 expect(combinationReview(groups,['OP09-060','OP09-056','OP09-056']).matched).toBe(true);
 expect(combinationReview(groups,['OP09-048','OP09-048']).matched).toBe(true);
 expect(combinationReview(groups,[]).detail).toContain('0/2 FAIL');
 });
 it('Emptee + supported-searcher shortcut requires the exact Stage printing AND any supported searcher',()=>{
 const groups:KeepGroup[]=[[card('OP09-060'),searcher]];
 const otherStage=catalog.find(c=>c.kind==='Stage'&&c.id!=='OP09-060')!.id;
 expect(combinationReview(groups,['OP09-060','OP09-056']).matched).toBe(true);
 expect(combinationReview(groups,['OP09-057','OP09-060','OP09-048']).matched).toBe(true);
 expect(combinationReview(groups,['OP09-060','OP09-048']).matched).toBe(false);
 expect(combinationReview(groups,['OP09-060']).matched).toBe(false);
 expect(combinationReview(groups,[otherStage,'OP09-056']).matched).toBe(false);
 expect(combinationReview(groups,['OP09-060','OP09-056']).detail).toContain('Emptee Bluffs Island (OP09-060) 1/1 match AND supported searcher (OP09-056 / OP09-057 / EB02-031) 1/1 match → MATCH');
 });
 it.each(['OP09-056','OP09-057','EB02-031'])('recognizes supported searcher %s',id=>expect(conditionMatches(searcher,id)).toBe(true));
 it('does not silently include other Stage/search effects as searchers',()=>{const id=catalog.find(c=>c.kind==='Stage'&&c.id!=='OP09-060')!.id;expect(conditionMatches(stage,id)).toBe(true);expect(conditionMatches(searcher,id)).toBe(false);expect(conditionMatches(searcher,'OP09-060')).toBe(false);});
 it.each([0,6,1.5])('rejects invalid minimum %s',min=>expect(validKeepGroups([[{...stage,min}]])).toBe(false));
 it.each(['OP09-042','OP99-999'])('rejects invalid specific condition %s',id=>expect(validKeepGroups([[card(id)]])).toBe(false));
 it('bounds groups and predicate count',()=>{expect(validKeepGroups([])).toBe(false);expect(validKeepGroups(Array(4).fill([stage]))).toBe(false);expect(validKeepGroups(Array(3).fill([stage,searcher,card('OP09-048')]))).toBe(false);});
 it.each(([
  [[stage,card('OP09-060',2)],[searcher,card('OP09-056')]],
  [[card('OP09-060',3)],[card('OP09-056',2)]],
  [[card('EB05-021')]],
  [[card('OP09-048',5)]],
 ] as KeepGroup[][]).map(groups=>({groups})))('signature baseline agrees with exhaustive physical five enumeration %#',({groups})=>{
 const counts={'OP09-060':3,'OP09-056':3,'EB05-021':2,'OP09-048':4};
 expect(combinationRedrawProbability(counts,'EB05-021',groups)).toBeCloseTo(brute(counts,'EB05-021',groups),12);
 });
 it('kept-hand later draws and fresh redraw use different populations',()=>{
 const c:Config={...defaultConfig,mode:'natural',keepRule:'combinations',keepGroups:[[stage,searcher]],turn:4};
 const p=combinationRedrawProbability(c.counts,c.target,c.keepGroups!);
 const k=c.counts[c.target],opening=1-missProbability(50,k,5);
 const independent=opening+(1-opening-p)*(1-missProbability(45,k,3))+p*(1-missProbability(50,k,8));
 expect(exactNatural(c)).toBeCloseTo(independent,12);
 });
 it('independent shuffle/draw Monte Carlo matches exact with overlaps',()=>{
 const c:Config={...defaultConfig,keepRule:'combinations',keepGroups:[[stage,card('OP09-060')],[searcher,card('OP09-056',2)]],mode:'natural',turn:3};
 const rng=seededRandom(87239),deck=deckFor(c.counts); let hits=0; const runs=20000;
 for(let i=0;i<runs;i++){
  const shuffle=()=>{const x=[...deck];for(let j=x.length-1;j>0;j--){const k=Math.floor(rng()*(j+1));[x[j],x[k]]=[x[k],x[j]];}return x;};
  let x=shuffle(),hand=x.splice(0,5);
  const keep=hand.includes(c.target)||c.keepGroups!.some(g=>g.every(cond=>hand.filter(id=>conditionMatches(cond,id)).length>=cond.min));
  if(!keep){x=shuffle();hand=x.splice(0,5);}hand.push(...x.splice(0,2));if(hand.includes(c.target))hits++;
 }
 expect(hits/runs).toBeCloseTo(exactNatural(c),2);
 });
 it('target overrides impossible groups with explicit replay reason',()=>{
 let found=false;for(let s=1;s<100;s++){const t=trial({...defaultConfig,keepRule:'combinations',keepGroups:[[card('OP01-004',5)]]},seededRandom(s),true);const review=t.steps.find(x=>x.label==='Opening hand review')!;if(review.detail.includes('Target present')){expect(t.mulligan).toBe(false);expect(review.detail).toContain('overrides conditions');expect(review.detail).toContain('FAIL');found=true;break;}}expect(found).toBe(true);
 });
 it('full settings roundtrip and legacy default migration do not borrow current settings',()=>{
 const config={...defaultConfig,keepRule:'combinations' as const,keepGroups:[[stage]],actionPriority:[...DEFAULT_ACTION_PRIORITY].reverse(),turn:6,don:10,seed:1,randomSeed:false,extraDraws:3};
 expect(migrateDeck(snapshotDeck(config))).toEqual(config);
 const legacy=migrateDeck({leader:config.leader,counts:config.counts,target:config.target});expect(legacy.keepGroups).toEqual(DEFAULT_KEEP_GROUPS);expect(legacy.actionPriority).toEqual(DEFAULT_ACTION_PRIORITY);expect(legacy.turn).toBe(defaultConfig.turn);
 expect(migrateDeck({...config,actionPriority:['bad']}).actionPriority).toEqual(DEFAULT_ACTION_PRIORITY);
 });
 it('priority is a strict four-action permutation',()=>{expect(validActionPriority(DEFAULT_ACTION_PRIORITY)).toBe(true);expect(validActionPriority([...DEFAULT_ACTION_PRIORITY].reverse())).toBe(true);expect(validActionPriority(['OP09-060','OP09-060','OP09-056','EB02-031'])).toBe(false);});
 it('stage-first and search-first produce deterministic different legal actions',()=>{
 const base={...defaultConfig,mulligan:false,reserveLeader:false,order:'second' as const};let found=false;
 for(let s=1;s<1000;s++){
 const first=trial(base,seededRandom(s),true),second=trial({...base,actionPriority:['OP09-056','OP09-057','EB02-031','OP09-060']},seededRandom(s),true);
 const actions=(t:typeof first)=>t.steps.filter(x=>x.label.startsWith('Play ')||x.label==='Emptee Bluffs Island');
 if(JSON.stringify(actions(first))!==JSON.stringify(actions(second))){found=true;expect(trial(base,seededRandom(s),true)).toEqual(first);for(const t of [first,second]){for(let turn=1;turn<=6;turn++)expect(t.steps.filter(x=>x.turn===turn&&x.label==='Emptee Bluffs Island').length).toBeLessThanOrEqual(1);expect(t.steps.every(x=>!x.state||x.state.donAvailable>=0)).toBe(true);expect(t.steps.filter(x=>x.label==='Play Emptee Bluffs Island').length).toBeLessThanOrEqual(1);}break;}
 }expect(found).toBe(true);
 });
});
