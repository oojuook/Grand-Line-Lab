// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {defaultConfig,type Result} from './engine';
import {simulate} from './server/engine-run';
import {GameReplay} from './components/GameReplay';
afterEach(()=>{cleanup();vi.useRealTimers();});
const store=vi.hoisted(()=>({runs:new Map<string,Result>()}));
vi.mock('./api',async()=>{
 const {replayTrial}=await import('./server/engine-run');
 return {
  errorMessage:(error:unknown)=>String(error),
  loadTrial:async(_user:unknown,runId:string,trial:number,maxTurns:number)=>({trial:replayTrial(store.runs.get(runId)!,trial-1,maxTurns)}),
 };
});
function clientResult(runId:string,config:any){
 const raw=simulate({...config});
 store.runs.set(runId,raw);
 return {runId,config:raw.config,n:raw.n,hits:raw.hits,ready:raw.ready,mulligans:raw.mulligans,interval:raw.interval,elapsed:raw.elapsed,exact:null};
}
const user={uid:'tester'} as never;
const result=clientResult('r_1',{...defaultConfig,runs:100,randomSeed:false});
const searcherResult=clientResult('r_2',{...defaultConfig,runs:100,randomSeed:false,mode:'search',keepRule:'searchers',keepSearchers:2});
describe('Visual trial replay',()=>{
 it('shows setup, hidden Life and complete action controls',async()=>{render(<GameReplay result={result} user={user}/>);await screen.findByText('Your hand');expect(screen.getByRole('heading',{name:'Trial replay · 1'})).toBeTruthy();expect(screen.getByText('Your hand')).toBeTruthy();expect(screen.getByText(/No deck order is shown/)).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Last step'}));expect(screen.getByRole('heading',{name:'Turn 3 checkpoint'})).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'First step'}));expect(screen.getByRole('heading',{name:'Shuffle & opening draw'})).toBeTruthy();});
 it('loads any trial and validates out-of-range input',()=>{render(<GameReplay result={result} user={user}/>);fireEvent.change(screen.getByLabelText('Trial number'),{target:{value:'100'}});fireEvent.click(screen.getByRole('button',{name:'Load trial'}));expect(screen.getByRole('heading',{name:'Trial replay · 100'})).toBeTruthy();fireEvent.change(screen.getByLabelText('Trial number'),{target:{value:'101'}});fireEvent.submit(screen.getByRole('button',{name:'Load trial'}).closest('form')!);expect(screen.getByRole('alert').textContent).toContain('1 to 100');});
 it('reveals hidden zones only on request and projects to turn six',async()=>{render(<GameReplay result={result} user={user}/>);await screen.findByText('Your hand');fireEvent.click(screen.getByLabelText(/Reveal hidden zones/));expect(screen.getByText('Top → bottom, left → right')).toBeTruthy();fireEvent.click(screen.getByLabelText(/Extend solo projection/));await screen.findByRole('button',{name:'Last step'});fireEvent.click(screen.getByRole('button',{name:'Last step'}));expect(screen.getByRole('heading',{name:'Turn 6 checkpoint'})).toBeTruthy();expect(result.hits).toHaveLength(6);});
 it('explains the searcher keep-or-redraw decision in the opening-hand review',async()=>{
  render(<GameReplay result={searcherResult} user={user}/>);
  await screen.findByText('Your hand');
  fireEvent.click(screen.getByText('Opening hand review').closest('button')!);
  expect(screen.getByRole('heading',{name:'Opening hand review'})).toBeTruthy();
  expect(screen.getAllByText(/qualifying keep cards/).some(element=>element.textContent?.includes('Decision:'))).toBe(true);
 });
 it('plays and pauses the timeline',async()=>{render(<GameReplay result={result} user={user}/>);await screen.findByText('Your hand');vi.useFakeTimers();fireEvent.click(screen.getByRole('button',{name:'Play replay'}));expect(screen.getByRole('button',{name:'Pause replay'})).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Pause replay'}));expect(screen.getByRole('button',{name:'Play replay'})).toBeTruthy();});
});
