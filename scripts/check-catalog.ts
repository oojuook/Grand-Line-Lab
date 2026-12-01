import {libraryCards,leaders,catalogMeta,getCard} from '../src/cards';
console.log(JSON.stringify({cards:libraryCards.length,leaders:leaders.length,categories:libraryCards.reduce((acc,c)=>({...acc,[c.kind]:(acc[c.kind]||0)+1}),{} as Record<string,number>),sets:[...new Set(libraryCards.map(c=>c.id.split('-')[0]))],snapshot:catalogMeta.fetchedAt,source:catalogMeta.source},null,2));
console.log('IMAGE SAMPLE',getCard('EB01-001')?.image);
for(const id of ['OP09-056','OP09-057','OP09-060','EB02-031'])console.log(id,getCard(id)?.effect);
