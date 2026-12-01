import {describe,expect,it} from 'vitest';
import {existsSync,statSync} from 'node:fs';
import {libraryCards} from './cards';
import artwork from './data/artwork-meta.json';
import atlasData from './data/artwork-atlas.json';
import type {AtlasEntry} from './components/CardImage';
const manifest=atlasData as Record<string,AtlasEntry>;
describe('locally hosted card artwork',()=>{
 it('has a valid locally hosted atlas entry for every catalog printing',()=>{expect(artwork.cached).toBe(libraryCards.length);expect(artwork.missing).toHaveLength(0);const files=new Set<string>();for(const card of libraryCards){const entry=manifest[card.id];expect(entry).toBeTruthy();expect(entry.x).toBeLessThan(entry.columns);expect(entry.y).toBeLessThan(entry.rows);files.add(entry.file);}expect(files.size).toBeLessThan(100);for(const filename of files){const file=new URL(`../src/assets/atlases/${filename}`,import.meta.url);expect(existsSync(file)).toBe(true);expect(statSync(file).size).toBeGreaterThan(100);}});
});
