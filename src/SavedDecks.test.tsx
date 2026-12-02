// @vitest-environment jsdom
import React,{useState} from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {defaultConfig} from './engine';
import {SavedDecks} from './components/SavedDecks';
import {readSavedDecks,SAVED_DECKS_KEY} from './savedDecks';
function Harness({initialConfig=defaultConfig}:{initialConfig?:typeof defaultConfig}){const [c,setC]=useState(structuredClone(initialConfig));return <><SavedDecks config={c} setConfig={setC} running={false}/><button onClick={()=>setC({...c,counts:{}})}>Empty draft</button><output>{Object.values(c.counts).reduce((a,b)=>a+b,0)} cards in draft</output><output>Keep: {c.keepCardIds.join(',')}</output></>;}
function save(name:string){fireEvent.change(screen.getByLabelText('Deck name'),{target:{value:name}});fireEvent.click(screen.getByRole('button',{name:'Save as new deck'}));}
beforeEach(()=>{localStorage.clear();vi.spyOn(window,'confirm').mockReturnValue(true);});afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe('Saved deck user workflows',()=>{
 it('saves multiple named lists, retains them on reload, and loads a chosen list',()=>{const view=render(<Harness/>);save('Buggy main');fireEvent.click(screen.getByText('Empty draft'));save('Work in progress');expect(readSavedDecks()).toHaveLength(2);fireEvent.change(screen.getByLabelText('Saved deck'),{target:{value:readSavedDecks()[0].id}});fireEvent.click(screen.getByRole('button',{name:'Load deck'}));expect(screen.getByText('50 cards in draft')).toBeTruthy();view.unmount();render(<Harness/>);expect(screen.getByText('2 saved')).toBeTruthy();});
 it('round-trips custom keep-card IDs through save, reload and load',()=>{
  const initial={...structuredClone(defaultConfig),keepRule:'searchers' as const,keepSearchers:3,keepCardIds:['OP09-048']};
  render(<Harness initialConfig={initial}/>);
  save('Custom keep');
  expect(readSavedDecks()[0].deck.keepCardIds).toEqual(['OP09-048']);
  fireEvent.click(screen.getByText('Empty draft'));
  fireEvent.change(screen.getByLabelText('Saved deck'),{target:{value:readSavedDecks()[0].id}});
  fireEvent.click(screen.getByRole('button',{name:'Load deck'}));
  expect(screen.getByText('Keep: OP09-048')).toBeTruthy();
  expect(screen.getByText('50 cards in draft')).toBeTruthy();
 });
 it('rejects duplicate names without overwriting a list',()=>{render(<Harness/>);save('Buggy');save('buggy');expect(screen.getByRole('alert').textContent).toContain('already exists');expect(readSavedDecks()).toHaveLength(1);});
 it('updates explicitly, renames without changing the saved deck, and deletes without clearing draft',()=>{render(<Harness/>);save('Original');fireEvent.click(screen.getByText('Empty draft'));expect(Object.keys(readSavedDecks()[0].deck.counts)).not.toHaveLength(0);fireEvent.click(screen.getByRole('button',{name:'Update saved deck'}));expect(readSavedDecks()[0].deck.counts).toEqual({});fireEvent.change(screen.getByLabelText('Deck name'),{target:{value:'New name'}});fireEvent.click(screen.getByRole('button',{name:'Rename'}));expect(readSavedDecks()[0].name).toBe('New name');fireEvent.click(screen.getByRole('button',{name:'Delete saved deck'}));expect(readSavedDecks()).toEqual([]);expect(screen.getByText('0 cards in draft')).toBeTruthy();});
 it('honors cancelled load, update and delete confirmations',()=>{render(<Harness/>);save('Keep');fireEvent.click(screen.getByText('Empty draft'));vi.mocked(window.confirm).mockReturnValue(false);fireEvent.click(screen.getByRole('button',{name:'Load deck'}));fireEvent.click(screen.getByRole('button',{name:'Update saved deck'}));fireEvent.click(screen.getByRole('button',{name:'Delete saved deck'}));expect(screen.getByText('0 cards in draft')).toBeTruthy();expect(Object.keys(readSavedDecks()[0].deck.counts)).not.toHaveLength(0);});
 it('preserves corrupted stored data and disables saving',()=>{localStorage.setItem(SAVED_DECKS_KEY,'broken');render(<Harness/>);expect(screen.getByRole('alert').textContent).toContain('has not been changed');expect((screen.getByRole('button',{name:'Save as new deck'}) as HTMLButtonElement).disabled).toBe(true);expect(localStorage.getItem(SAVED_DECKS_KEY)).toBe('broken');});
 it('does not claim success when storage is full',()=>{render(<Harness/>);vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('Quota exceeded');});save('Not saved');expect(screen.getByRole('alert').textContent).toContain('No changes were saved');expect(readSavedDecks()).toEqual([]);expect(document.querySelector('[role="status"]')).toBeNull();});
});
