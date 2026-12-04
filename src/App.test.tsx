// @vitest-environment jsdom
import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import type {Result} from './engine';
const store=vi.hoisted(()=>({runs:new Map<string,Result>(),seq:0}));
// The browser no longer hosts an engine: the API mock runs the server engine and
// returns only the stripped, seed-free response the real route returns.
vi.mock('./api',async()=>{
 const actual=await vi.importActual<typeof import('./api')>('./api');
 const {simulate}=await import('./server/engine-run');
 const {replayTrial}=await import('./server/engine-run');
 const {safeExactNatural}=await import('./server/exact');
 return {...actual,
  runSimulation:async(_user:unknown,config:any)=>{
   const runId='r_'+String(++store.seq).padStart(24,'0');
   const result=simulate({...config});
   store.runs.set(runId,result);
   return {runId,result:{config:result.config,n:result.n,hits:result.hits,ready:result.ready,mulligans:result.mulligans,interval:result.interval,elapsed:result.elapsed},exact:safeExactNatural(config).exact};
  },
  loadTrial:async(_user:unknown,runId:string,trial:number,maxTurns:number)=>({trial:replayTrial(store.runs.get(runId)!,trial-1,maxTurns)}),
 };
});
vi.mock('./auth/useGoogleAuth',()=>({useGoogleAuth:()=>({user:{uid:'tester',displayName:'Tester',email:'tester@example.com'},loading:false,busy:false,master:false,verifiedGoogle:true,error:'',setupError:'',signIn:vi.fn(),signOut:vi.fn(),refreshRole:vi.fn()})}));
vi.mock('./useEntitlement',()=>({useEntitlement:()=>({entitlement:{active:true,plan:'monthly',source:'stripe',expiresAt:null,owner:false},loading:false,error:'',refresh:vi.fn()})}));
import App from './App';
import { accountDraftKey } from './useWorkingDraft';
const accountStorageKey = accountDraftKey('tester');
beforeEach(()=>{localStorage.clear();history.replaceState(null,'','#cards');vi.stubGlobal('scrollTo',vi.fn());});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
function openSimulator(){render(<App/>);fireEvent.click(screen.getByRole('button',{name:'Simulator'}));}
describe('Draw Lab user journeys',()=>{
 it('opens with the modified Buggy deck and no fabricated results',()=>{openSimulator();expect((screen.getByLabelText(/Target card/) as HTMLSelectElement).value).toBe('EB05-021');expect(screen.getByText('50 / 50')).toBeTruthy();expect(screen.getByText(/Hope ×2 replacing/)).toBeTruthy();expect(screen.getByText('No sample data is shown. Choose your settings and run a simulation.')).toBeTruthy();});
 it('maps going second at 5 DON to turn 3 with 6 DON',()=>{openSimulator();fireEvent.click(screen.getByRole('button',{name:'DON milestone'}));fireEvent.change(screen.getByLabelText('Play order'),{target:{value:'second'}});expect(screen.getByText(/second player passes the odd milestone/)).toBeTruthy();expect((screen.getByLabelText('At least this DON') as HTMLSelectElement).value).toBe('5');});
 it('runs the selected number of games and marks changed settings stale',async()=>{openSimulator();fireEvent.change(screen.getByLabelText('Number of simulations'),{target:{value:'100'}});fireEvent.click(screen.getByRole('button',{name:'Run simulation'}));await screen.findByText(/successful games/);expect((screen.getByRole('button',{name:'Export CSV'}) as HTMLButtonElement).disabled).toBe(false);expect(screen.getByRole('heading',{name:'Trial replay · 1'})).toBeTruthy();fireEvent.change(screen.getByLabelText('Play order'),{target:{value:'second'}});expect(screen.getByText(/Settings changed. Run again/)).toBeTruthy();});
 it('blocks a non-50-card deck and resets all settings',async()=>{openSimulator();fireEvent.change(screen.getByLabelText('Copies of EB02-031'),{target:{value:'1'}});expect(screen.getAllByRole('alert').some(element=>element.textContent?.includes('exactly 50'))).toBe(true);fireEvent.click(screen.getByRole('button',{name:'Run simulation'}));await waitFor(()=>expect(screen.queryByText(/successful games/)).toBeNull());fireEvent.click(screen.getByRole('button',{name:'Reset experiment'}));expect(screen.getByText('50 / 50')).toBeTruthy();expect(screen.queryAllByRole('alert').some(element=>element.textContent?.includes('exactly 50'))).toBe(false);});
 it('supports either Alvida printing and natural-only mode',()=>{openSimulator();fireEvent.change(screen.getByLabelText(/Target card/),{target:{value:'alvida-any'}});expect(screen.getByText('6 copies in your current deck')).toBeTruthy();fireEvent.change(screen.getByLabelText(/Simulation model/),{target:{value:'natural'}});expect(screen.queryByText('Save 5 DON for Buggy')).toBeNull();});
 it('persists the selected card-count keep strategy across reloads and natural-only mode',async()=>{
  openSimulator();
  fireEvent.click(screen.getByRole('button',{name:'Legacy card-count keep rule'}));
  fireEvent.change(screen.getByLabelText(/Keep threshold/),{target:{value:'3'}});
  fireEvent.change(screen.getByLabelText('Add a custom keep card'),{target:{value:'OP09-048'}});
  fireEvent.click(screen.getByRole('button',{name:'Add'}));
  await waitFor(()=>expect(JSON.parse(localStorage.getItem(accountStorageKey)!).keepCardIds).toEqual(['OP09-048']));
  cleanup();
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Simulator'}));
  expect((screen.getByLabelText(/Keep threshold/) as HTMLSelectElement).value).toBe('3');
  expect(within(screen.getByRole('group',{name:'Custom keep cards'})).getByText('OP09-048')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Simulation model/),{target:{value:'natural'}});
  await waitFor(()=>expect(JSON.parse(localStorage.getItem(accountStorageKey)!).keepRule).toBe('searchers'));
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
   const saved=JSON.parse(localStorage.getItem(accountStorageKey)!);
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
