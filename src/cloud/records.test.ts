import {it,expect} from 'vitest';
import {Timestamp} from 'firebase/firestore';
import {createHash} from 'node:crypto';
import {encodeDeck,decodeCloudRecords,checkedCloudRecord,cloudNameId} from './model';
import {defaultConfig} from '../engine';
const wire=(name:string)=>encodeDeck(name,defaultConfig,1,Timestamp.fromMillis(0));
it('healthy records remain visible when another document is malformed or name/ID mismatched',async()=>{const good=wire('Good'),bad=wire('Bad');const result=await decodeCloudRecords([{id:await cloudNameId('Good'),data:good},{id:'bad',data:{} as any},{id:await cloudNameId('Wrong'),data:bad}]);expect(result.decks.map(d=>d.name)).toEqual(['Good']);expect(result.warnings).toHaveLength(2);});
it('legacy NFD hashes remain readable with warnings, not automatically renamed',async()=>{const name='Cafe\u0301',old={...wire(name),name};const id=createHash('sha256').update(name.toLowerCase()).digest('hex');const result=await decodeCloudRecords([{id,data:old}]);expect(result.decks[0].name).toBe(name);expect(result.warnings[0]).toContain('Legacy');expect(await checkedCloudRecord(id,old)).toMatchObject({name});});
it('canonically conflicting legacy/NFC records are quarantined while unrelated records survive',async()=>{const legacy='Cafe\u0301',id=createHash('sha256').update(legacy.toLowerCase()).digest('hex');const result=await decodeCloudRecords([{id,data:{...wire(legacy),name:legacy}},{id:await cloudNameId('Café'),data:wire('Café')},{id:await cloudNameId('Other'),data:wire('Other')}]);expect(result.decks.map(d=>d.name)).toEqual(['Other']);expect(result.warnings).toHaveLength(2);});
it('valid tombstones are filtered rather than treated as corrupt',async()=>{const result=await decodeCloudRecords([{id:await cloudNameId('Deleted'),data:{...wire('Deleted'),deleted:true,revision:2}}]);expect(result).toEqual({decks:[],warnings:[]});});

it('unknown and missing cloud fields are corrupt, not silently migrated/rewritten',async()=>{const good=wire('Good'),missing=wire('Missing'),unknown=wire('Unknown');delete (missing.deck as any).seed;(unknown as any).unexpected=true;const result=await decodeCloudRecords([{id:await cloudNameId('Good'),data:good},{id:await cloudNameId('Missing'),data:missing},{id:await cloudNameId('Unknown'),data:unknown}]);expect(result.decks.map(d=>d.name)).toEqual(['Good']);expect(result.warnings).toHaveLength(2);});
