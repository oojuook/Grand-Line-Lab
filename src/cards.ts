import rawCatalog from './data/catalog.json';
import metadata from './data/catalog-meta.json';
export type CatalogCard={id:string;name:string;cost:number;life:number|null;power:number|null;colors:string[];kind:'Leader'|'Character'|'Event'|'Stage';types:string[];effect:string;trigger:string;image:string;set:string};
export type Card = {id:string;name:string;count:number;cost:number;kind:'Leader'|'Character'|'Event'|'Stage';crossGuild:boolean;baroque:boolean;colors?:string[];life?:number|null;power?:number|null;types?:string[];image?:string;set?:string;trigger?:string;effect?:string;action?:'searchMr3'|'searchGuild'|'searchHope'|'stage'|'drawMr3'|'drawAlvida'|'drawMihawk'|'drawMohjiCabaji'|'drawCrocodile'|'drawBigAlvida'};
export const DECK_SOURCE='https://gumgum.gg/one-piece/decklists/deck/east/op18/9946846a-339b-45c5-bc3f-15453851bc6c';
export const OFFICIAL_RULES='https://en.onepiece-cardgame.com/rules/';
export const cards:Card[]=[
 {id:'OP09-056',name:'Mr.3 (Galdino)',count:4,cost:1,kind:'Character',crossGuild:true,baroque:true,action:'searchMr3',effect:'On Play: look at top 4; add 1 Cross Guild or Baroque Works card other than any Mr.3 (Galdino). Put the rest on the bottom in any order.'},
 {id:'OP18-047',name:'Mr.1 (Daz.Bonez)',count:4,cost:2,kind:'Character',crossGuild:true,baroque:true},
 {id:'ST25-002',name:'Cabaji',count:4,cost:4,kind:'Character',crossGuild:true,baroque:false},
 {id:'ST25-004',name:'Buggy',count:2,cost:4,kind:'Character',crossGuild:true,baroque:false},
 {id:'ST25-005',name:'Mohji',count:4,cost:4,kind:'Character',crossGuild:true,baroque:false,effect:'On K.O. draw is not used: this model has no opponent removal.'},
 {id:'OP16-056',name:'Mr.3 (Galdino)',count:4,cost:4,kind:'Character',crossGuild:false,baroque:true,action:'drawMr3',effect:'Activate Main: trash this Character to draw 2. Opponent attack restriction is outside the model.'},
 {id:'ST25-001',name:'Alvida',count:2,cost:4,kind:'Character',crossGuild:true,baroque:false,action:'drawAlvida',effect:'On Play, with Buggy Leader: draw 3 and trash 2. Conditional cost increase is irrelevant to the supported searches.'},
 {id:'OP09-048',name:'Dracule Mihawk',count:4,cost:6,kind:'Character',crossGuild:true,baroque:false,action:'drawMihawk',effect:'On Play: draw 2 and trash 1.'},
 {id:'OP16-051',name:'Mohji & Cabaji',count:2,cost:6,kind:'Character',crossGuild:true,baroque:false,action:'drawMohjiCabaji',effect:'On Play: if hand has 5 or fewer cards, draw 2.'},
 {id:'ST25-003',name:'Crocodile & Mihawk',count:4,cost:8,kind:'Character',crossGuild:true,baroque:true,action:'drawCrocodile',effect:'On Play: draw 2, trash 1, then play up to 1 Cross Guild Character costing 4 or less.'},
 {id:'EB05-021',name:'Alvida',count:4,cost:9,kind:'Character',crossGuild:true,baroque:false,action:'drawBigAlvida',effect:'On Play: draw 2, then play up to 1 Cross Guild Character costing 8 or less. No further Characters may be played that turn.'},
 {id:'OP09-051',name:'Buggy',count:4,cost:10,kind:'Character',crossGuild:true,baroque:false},
 {id:'EB02-031',name:'Hope',count:2,cost:2,kind:'Event',crossGuild:false,baroque:false,action:'searchHope',effect:'Main: look at top 4, add up to 1 card costing 4 or more, put the rest on bottom in any order. Trigger activates Main; no Life damage is simulated.'},
 {id:'OP09-057',name:'Cross Guild',count:4,cost:1,kind:'Event',crossGuild:true,baroque:false,action:'searchGuild',effect:'Main: look at top 4, add up to 1 Cross Guild card, put the rest on bottom in any order. Trigger activates Main; no Life damage is simulated.'},
 {id:'OP09-060',name:'Emptee Bluffs Island',count:2,cost:1,kind:'Stage',crossGuild:true,baroque:false,action:'stage',effect:'Activate Main: bottom 2 hand cards and rest the Stage to draw 2, with a Cross Guild Leader. Once per Stage refresh.'}
];
export const originalCounts=Object.fromEntries(cards.map(c=>[c.id,c.count]));
const normalized=(rawCatalog as CatalogCard[]).map(c=>({...c,count:0,crossGuild:c.types.some(t=>t.toLowerCase()==='cross guild'),baroque:c.types.some(t=>t.toLowerCase().includes('baroque works'))}));
const merged=new Map<string,Card>(normalized.map(c=>[c.id,c]));
for(const c of cards){const data=merged.get(c.id);merged.set(c.id,{...data,...c,effect:data?.effect||c.effect,colors:data?.colors||['blue'],types:data?.types||[...(c.crossGuild?['Cross Guild']:[]),...(c.baroque?['Baroque Works']:[])],set:data?.set||c.id.split('-')[0]});}
if(!merged.has('OP09-042'))merged.set('OP09-042',{id:'OP09-042',name:'Buggy',count:0,cost:0,kind:'Leader',crossGuild:true,baroque:false,life:5,colors:['blue'],types:['Cross Guild'],set:'OP09',effect:'Activate Main: rest 5 DON and trash 1 hand card to play up to 1 Cross Guild Character from your hand.'});
export const libraryCards=[...merged.values()].sort((a,b)=>a.id.localeCompare(b.id));
export const catalogMeta=metadata as {source:string;sourceUrls:string[];fetchedAt:string;uniqueCards:number;notes:string[];sets:string[]};
export const byId=Object.fromEntries(libraryCards.map(c=>[c.id,c])) as Record<string,Card>;
export const getCard=(id:string)=>Object.prototype.hasOwnProperty.call(byId,id)?byId[id]:undefined;
export const leaders=libraryCards.filter(c=>c.kind==='Leader');
export const selectedCards=(counts:Record<string,number>)=>Object.keys(counts).filter(id=>counts[id]>0&&getCard(id)).map(id=>byId[id]).sort((a,b)=>a.cost-b.cost||a.id.localeCompare(b.id));
export const leaderFor=(leader?:string)=>getCard(leader||'OP09-042');
export const maxCopies=(card:Card)=>/any number of this card/i.test(card.effect||'')?50:4;
export const compatible=(card:Card,leader?:string)=>card.kind!=='Leader'&&(card.colors||[]).some(color=>leaderFor(leader)?.colors?.includes(color));
export function targetIds(target:string){return target==='alvida-any'?['EB05-021','ST25-001']:[target];}
export function deckSize(counts:Record<string,number>){return Object.values(counts).reduce((sum,n)=>sum+(Number.isFinite(n)?n:0),0);}
export function targetCount(target:string,counts:Record<string,number>){return targetIds(target).reduce((sum,id)=>sum+(Object.prototype.hasOwnProperty.call(counts,id)?counts[id]||0:0),0);}
export const sourceLinks=[{name:'Original GumGum list',url:DECK_SOURCE},{name:'Official rulebook & updates',url:OFFICIAL_RULES},{name:'Official ST25 card list',url:'https://en.onepiece-cardgame.com/cardlist/?series=569025'},{name:'Hope EB02-031',url:'https://en.onepiece-cardgame.com/cardlist/?search=true&freewords=EB02-031'},{name:'9-cost Alvida EB05-021',url:'https://en.onepiece-cardgame.com/cardlist/?search=true&freewords=EB05-021'},{name:'Emptee Bluffs Island',url:'https://en.onepiece-cardgame.com/cardlist/?search=true&freewords=OP09-060'},{name:'Mr.3 OP16-056',url:'https://en.onepiece-cardgame.com/cardlist/?search=true&freewords=OP16-056'},{name:'Mohji & Cabaji',url:'https://en.onepiece-cardgame.com/cardlist/?search=true&freewords=OP16-051'}];
