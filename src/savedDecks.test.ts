// @vitest-environment jsdom
import {beforeEach,describe,expect,it,vi,afterEach} from 'vitest';
import {defaultConfig} from './engine';
import {deckName,parseSavedDecks,readSavedDecks,writeSavedDecks,snapshotDeck,sameDeck,SAVED_DECKS_KEY,type SavedDeck} from './savedDecks';
const slot=(name='Buggy',id='1'):SavedDeck=>({id,name,updatedAt:'2026-12-01T03:00:00Z',deck:snapshotDeck(defaultConfig)});
beforeEach(()=>localStorage.clear());afterEach(()=>vi.restoreAllMocks());
describe('Named deck persistence',()=>{
 it('starts empty and persists multiple independent slots',()=>{expect(readSavedDecks()).toEqual([]);const decks=[slot(),slot('Second build','2')];writeSavedDecks(decks,[]);expect(readSavedDecks()).toEqual(decks);});
 it('snapshots card counts without sharing mutable references',()=>{const c=structuredClone(defaultConfig),d=snapshotDeck(c);c.counts['EB02-031']=1;expect(d.counts['EB02-031']).toBe(2);});
 it('normalizes zero counts, entry order and custom keep-card order for draft comparison',()=>{const a=snapshotDeck({...defaultConfig,keepCardIds:['OP09-048','EB01-002']}),b={...a,counts:Object.fromEntries(Object.entries(a.counts).reverse()),keepCardIds:['EB01-002','OP09-048']};b.counts['OP01-077']=0;expect(sameDeck(a,b)).toBe(true);expect(sameDeck(a,{...b,target:'ST25-001'})).toBe(false);});
 it('accepts empty and incompatible drafts without treating them as valid simulations',()=>{const d=slot();d.deck.counts={};expect(parseSavedDecks(JSON.stringify([d]))).toHaveLength(1);d.deck.counts={'OP01-001':1};expect(()=>parseSavedDecks(JSON.stringify([d]))).toThrow();});
 it('migrates legacy slots that predate keep-rule settings without blocking the collection', () => {
  const legacy = slot('Legacy');
  delete (legacy.deck as Record<string, unknown>).keepRule;
  delete (legacy.deck as Record<string, unknown>).keepSearchers;
  delete (legacy.deck as Record<string, unknown>).keepCardIds;
  expect(parseSavedDecks(JSON.stringify([legacy]))).toEqual([slot('Legacy')]);
  const natural = slot('Natural');
  natural.deck.mode = 'natural';
  natural.deck.keepRule = 'searchers';
  expect(parseSavedDecks(JSON.stringify([natural]))[0].deck.keepRule).toBe('searchers');
 });
 it('rejects malformed keep-rule values while accepting a valid integer threshold', () => {
  const fractional = slot();
  fractional.deck.keepSearchers = 2.5;
  expect(() => parseSavedDecks(JSON.stringify([fractional]))).toThrow();
  const valid = slot();
  valid.deck.keepRule = 'searchers';
  valid.deck.keepSearchers = 5;
  expect(parseSavedDecks(JSON.stringify([valid]))[0].deck.keepSearchers).toBe(5);
 });
 it('sanitizes malformed or stale custom keep-card IDs without locking the whole collection', () => {
  const messy = slot();
  messy.deck.keepRule = 'searchers';
  messy.deck.keepCardIds = ['OP09-048', 'OP99-999', 'OP09-042', 'EB05-021', 'OP09-048'];
  expect(parseSavedDecks(JSON.stringify([messy]))[0].deck.keepCardIds).toEqual(['OP09-048']);
 });
 it('rejects duplicate names and IDs',()=>{expect(()=>parseSavedDecks(JSON.stringify([slot(),slot('buggy','2')]))).toThrow();expect(()=>parseSavedDecks(JSON.stringify([slot(),slot('Another')]))).toThrow();});
 it('validates names, malformed collections, unknown cards and counts',()=>{expect(deckName('  Blue Buggy  ')).toBe('Blue Buggy');for(const name of ['', 'a'.repeat(81)])expect(()=>deckName(name)).toThrow();for(const raw of ['null','{}','broken'])expect(()=>parseSavedDecks(raw)).toThrow();for(const counts of [{toString:1},{'EB02-031':-1},{'EB02-031':5},{'EB02-031':1.5}])expect(()=>parseSavedDecks(JSON.stringify([{...slot(),deck:{...slot().deck,counts}}]))).toThrow();});
 it('does not overwrite corrupted or concurrently changed storage',()=>{localStorage.setItem(SAVED_DECKS_KEY,'broken');expect(()=>writeSavedDecks([slot()],[])).toThrow();expect(localStorage.getItem(SAVED_DECKS_KEY)).toBe('broken');localStorage.setItem(SAVED_DECKS_KEY,JSON.stringify([slot()]));expect(()=>writeSavedDecks([slot('New','2')],[])).toThrow(/another tab/);expect(readSavedDecks()[0].name).toBe('Buggy');});
 it('surfaces quota failures without claiming persistence',()=>{vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('Quota exceeded');});expect(()=>writeSavedDecks([slot()],[])).toThrow('Quota exceeded');expect(readSavedDecks()).toEqual([]);});
});
