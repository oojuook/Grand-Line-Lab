// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {defaultConfig,simulate} from './engine';
import {GameReplay} from './components/GameReplay';
afterEach(()=>{cleanup();vi.useRealTimers();});
const result=simulate({...defaultConfig,runs:100,randomSeed:false});
const searcherResult=simulate({...defaultConfig,runs:100,randomSeed:false,mode:'search',keepRule:'searchers',keepSearchers:2});
describe('Visual trial replay',()=>{
 it('shows setup, hidden Life and complete action controls',()=>{render(<GameReplay result={result}/>);expect(screen.getByRole('heading',{name:'Trial replay · 1'})).toBeTruthy();expect(screen.getByText('Your hand')).toBeTruthy();expect(screen.getByText(/No deck order is shown/)).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Last step'}));expect(screen.getByRole('heading',{name:'Turn 3 checkpoint'})).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'First step'}));expect(screen.getByRole('heading',{name:'Shuffle & opening draw'})).toBeTruthy();});
 it('loads any trial and validates out-of-range input',()=>{render(<GameReplay result={result}/>);fireEvent.change(screen.getByLabelText('Trial number'),{target:{value:'100'}});fireEvent.click(screen.getByRole('button',{name:'Load trial'}));expect(screen.getByRole('heading',{name:'Trial replay · 100'})).toBeTruthy();fireEvent.change(screen.getByLabelText('Trial number'),{target:{value:'101'}});fireEvent.submit(screen.getByRole('button',{name:'Load trial'}).closest('form')!);expect(screen.getByRole('alert').textContent).toContain('1 to 100');});
 it('reveals hidden zones only on request and projects to turn six',()=>{render(<GameReplay result={result}/>);fireEvent.click(screen.getByLabelText(/Reveal hidden zones/));expect(screen.getByText('Top → bottom, left → right')).toBeTruthy();fireEvent.click(screen.getByLabelText(/Extend solo projection/));fireEvent.click(screen.getByRole('button',{name:'Last step'}));expect(screen.getByRole('heading',{name:'Turn 6 checkpoint'})).toBeTruthy();expect(result.hits).toHaveLength(6);});
 it('explains the searcher keep-or-redraw decision in the opening-hand review',()=>{
  render(<GameReplay result={searcherResult}/>);
  fireEvent.click(screen.getByText('Opening hand review').closest('button')!);
  expect(screen.getByRole('heading',{name:'Opening hand review'})).toBeTruthy();
  expect(screen.getAllByText(/qualifying keep cards/).some(element=>element.textContent?.includes('Decision:'))).toBe(true);
 });
 it('plays and pauses the timeline',()=>{vi.useFakeTimers();render(<GameReplay result={result}/>);fireEvent.click(screen.getByRole('button',{name:'Play replay'}));expect(screen.getByRole('button',{name:'Pause replay'})).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Pause replay'}));expect(screen.getByRole('button',{name:'Play replay'})).toBeTruthy();});
});
