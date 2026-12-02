// @vitest-environment jsdom
import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {simulate,type Config} from './engine';
vi.mock('./simulation.worker?worker&inline',()=>({default:class MockWorker{
 onmessage:((event:{data:unknown})=>void)|null=null;onerror:unknown=null;stopped=false;
 postMessage(config:Config){Promise.resolve().then(()=>{if(!this.stopped)this.onmessage?.({data:{type:'result',result:simulate(config)}});});}
 terminate(){this.stopped=true;}
}}));
import App from './App';
import { STORAGE_KEY } from './deck';
beforeEach(()=>{localStorage.clear();history.replaceState(null,'','#cards');vi.stubGlobal('scrollTo',vi.fn());});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
function openSimulator(){render(<App/>);fireEvent.click(screen.getByRole('button',{name:'Simulator'}));}
describe('Draw Lab user journeys',()=>{
 it('opens with the modified Buggy deck and no fabricated results',()=>{openSimulator();expect((screen.getByLabelText(/Target card/) as HTMLSelectElement).value).toBe('EB05-021');expect(screen.getByText('50 / 50')).toBeTruthy();expect(screen.getByText(/Hope ×2 replacing/)).toBeTruthy();expect(screen.getByText('No sample data is shown. Choose your settings and run a simulation.')).toBeTruthy();});
 it('maps going second at 5 DON to turn 3 with 6 DON',()=>{openSimulator();fireEvent.click(screen.getByRole('button',{name:'DON milestone'}));fireEvent.change(screen.getByLabelText('Play order'),{target:{value:'second'}});expect(screen.getByText(/second player passes the odd milestone/)).toBeTruthy();expect((screen.getByLabelText('At least this DON') as HTMLSelectElement).value).toBe('5');});
 it('runs the selected number of games and marks changed settings stale',async()=>{openSimulator();fireEvent.change(screen.getByLabelText('Number of simulations'),{target:{value:'100'}});fireEvent.click(screen.getByRole('button',{name:'Run simulation'}));await screen.findByText(/successful games/);expect((screen.getByRole('button',{name:'Export CSV'}) as HTMLButtonElement).disabled).toBe(false);expect(screen.getByRole('heading',{name:'Trial replay · 1'})).toBeTruthy();fireEvent.change(screen.getByLabelText('Play order'),{target:{value:'second'}});expect(screen.getByText(/Settings changed. Run again/)).toBeTruthy();});
 it('blocks a non-50-card deck and resets all settings',async()=>{openSimulator();fireEvent.change(screen.getByLabelText('Copies of EB02-031'),{target:{value:'1'}});expect(screen.getByRole('alert').textContent).toContain('exactly 50');fireEvent.click(screen.getByRole('button',{name:'Run simulation'}));await waitFor(()=>expect(screen.queryByText(/successful games/)).toBeNull());fireEvent.click(screen.getByRole('button',{name:'Reset experiment'}));expect(screen.getByText('50 / 50')).toBeTruthy();expect(screen.queryByRole('alert')).toBeNull();});
 it('supports either Alvida printing and natural-only mode',()=>{openSimulator();fireEvent.change(screen.getByLabelText(/Target card/),{target:{value:'alvida-any'}});expect(screen.getByText('6 copies in your current deck')).toBeTruthy();fireEvent.change(screen.getByLabelText(/Simulation model/),{target:{value:'natural'}});expect(screen.queryByText('Save 5 DON for Buggy')).toBeNull();});
 it('persists the selected card-count keep strategy across reloads and natural-only mode',async()=>{
  openSimulator();
  fireEvent.click(screen.getByRole('button',{name:'Legacy card-count keep rule'}));
  fireEvent.change(screen.getByLabelText(/Keep threshold/),{target:{value:'3'}});
  fireEvent.change(screen.getByLabelText('Add a custom keep card'),{target:{value:'OP09-048'}});
  fireEvent.click(screen.getByRole('button',{name:'Add'}));
  await waitFor(()=>expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).keepCardIds).toEqual(['OP09-048']));
  cleanup();
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Simulator'}));
  expect((screen.getByLabelText(/Keep threshold/) as HTMLSelectElement).value).toBe('3');
  expect(within(screen.getByRole('group',{name:'Custom keep cards'})).getByText('OP09-048')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Simulation model/),{target:{value:'natural'}});
  await waitFor(()=>expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).keepRule).toBe('searchers'));
  expect(screen.getByLabelText(/Keep threshold/)).toBeTruthy();
 });
 it('shows target-missing conditions in the main mulligan rule and persists the Emptee searcher shortcut',async()=>{
  openSimulator();
  expect(screen.getByRole('button',{name:'Keep if target present only'})).toBeTruthy();
  expect(screen.getByText(/If the target is present, the full opening hand is always kept/)).toBeTruthy();
  expect(screen.queryByRole('group',{name:'Target-absent mulligan conditions'})).toBeNull();
  expect(screen.getAllByRole('button',{name:'Emptee Bluffs Island + 1 searcher'})).toHaveLength(1);
  fireEvent.click(screen.getByRole('button',{name:'Emptee Bluffs Island + 1 searcher'}));
  await waitFor(()=>{
   const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)!);
   expect(saved.keepRule).toBe('combinations');
   expect(saved.keepGroups).toEqual([[{kind:'card',cardId:'OP09-060',min:1},{kind:'searcher',cardId:'',min:1}]]);
  });
  cleanup();
  render(<App/>);fireEvent.click(screen.getByRole('button',{name:'Simulator'}));
  expect((screen.getByLabelText('Group 1 condition 1') as HTMLSelectElement).value).toBe('card');
  expect((screen.getByLabelText('Group 1 card 1') as HTMLSelectElement).value).toBe('OP09-060');
  expect((screen.getByLabelText('Group 1 condition 2') as HTMLSelectElement).value).toBe('searcher');
  fireEvent.click(screen.getByRole('button',{name:'Legacy card-count keep rule'}));
  expect(screen.queryByRole('group',{name:'Target-absent mulligan conditions'})).toBeNull();
 });
});
