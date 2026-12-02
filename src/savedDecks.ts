import {migrateDeck} from './deckSnapshot';
import type {Config} from './engine';
export const SAVED_DECKS_KEY='grand-line-lab-saved-decks-v1';
export type DeckSnapshot=Config;
export type SavedDeck={id:string;name:string;updatedAt:string;deck:DeckSnapshot};
export const snapshotDeck=(c:DeckSnapshot):DeckSnapshot=>migrateDeck(c);
export function sameDeck(a:DeckSnapshot,b:DeckSnapshot){const normalize=(c:DeckSnapshot)=>{const snapshot=snapshotDeck(c);return{...snapshot,keepCardIds:[...snapshot.keepCardIds].sort((a,b)=>a.localeCompare(b)),counts:Object.entries(c.counts).filter(([,n])=>n>0).sort(([a],[b])=>a.localeCompare(b))};};return JSON.stringify(normalize(a))===JSON.stringify(normalize(b));}
export function deckName(name:string){const value=name.trim();if(!value||value.length>80)throw new Error('Enter a deck name from 1 to 80 characters.');return value;}
export function parseSavedDecks(raw:string|null):SavedDeck[]{
 if(raw===null)return[];
 const list:unknown=JSON.parse(raw);if(!Array.isArray(list))throw new Error('Invalid saved deck collection.');
 const ids=new Set<string>(),names=new Set<string>(),normalized:SavedDeck[]=[];
 for(const item of list){
  if(!item||typeof item.id!=='string'||!item.id||ids.has(item.id)||typeof item.name!=='string'||deckName(item.name)!==item.name||names.has(item.name.toLowerCase())||typeof item.updatedAt!=='string'||!Number.isFinite(Date.parse(item.updatedAt)))throw new Error('Invalid saved deck details.');
  ids.add(item.id);names.add(item.name.toLowerCase());
  normalized.push({id:item.id,name:item.name,updatedAt:item.updatedAt,deck:migrateDeck(item.deck)});
 }
 return normalized;
}
export function readSavedDecks(){return parseSavedDecks(localStorage.getItem(SAVED_DECKS_KEY));}
export function writeSavedDecks(decks:SavedDeck[],expected:SavedDeck[]){
 const current=readSavedDecks();if(JSON.stringify(current)!==JSON.stringify(expected))throw new Error('Saved decks changed in another tab. Reload saved decks before trying again.');
 parseSavedDecks(JSON.stringify(decks));localStorage.setItem(SAVED_DECKS_KEY,JSON.stringify(decks));
}
