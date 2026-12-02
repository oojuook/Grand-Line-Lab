// @vitest-environment jsdom
import React,{useState} from 'react';
import {afterEach,describe,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {defaultConfig,type Config} from './engine';
import {KeepCardPicker} from './components/KeepCardPicker';
afterEach(cleanup);
function Harness({disabled=false}:{disabled?:boolean}){const [config,setConfig]=useState<Config>(structuredClone(defaultConfig));return <KeepCardPicker config={config} set={patch=>setConfig(current=>({...current,...patch}))} disabled={disabled}/>;}
const input=()=>screen.getByLabelText('Add a custom keep card');
const add=()=>fireEvent.click(screen.getByRole('button',{name:'Add'}));
const enterKey=()=>fireEvent.keyDown(input(),{key:'Enter'});
const enter=(value:string)=>fireEvent.change(input(),{target:{value:value}});
describe('Custom keep-card picker',()=>{
 it('adds a catalog card by number, rejects unknown IDs and Leaders, and removes an added card',()=>{
  render(<Harness/>);
  enter('op09-048');add();
  expect(screen.getByText('OP09-048')).toBeTruthy();
  enter('OP99-999');add();
  expect(screen.getByRole('alert').textContent).toContain('not a card');
  enter('OP09-042');add();
  expect(screen.getByRole('alert').textContent).toContain('Leaders cannot');
  const removeButtons=screen.getAllByRole('button',{name:/Remove /});
  fireEvent.click(removeButtons[0]);
  expect(screen.queryByText('OP09-048')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
 });
 it('accepts a unique exact name and asks for a number when a name has multiple printings',()=>{
  render(<Harness/>);
  enter('Doma');enterKey();
  expect(screen.getByText(/EB01-005/)).toBeTruthy();
  enter('Dracule Mihawk');add();
  expect(screen.getByRole('alert').textContent).toContain('Multiple printings');
 });
 it('rejects duplicate cards, built-in keep cards, and the selected target',()=>{
  render(<Harness/>);
  enter('OP09-048');add();
  enter('OP09-048');add();
  expect(screen.getByRole('alert').textContent).toContain('already selected');
  enter('OP09-056');add();
  expect(screen.getByRole('alert').textContent).toContain('built-in keep card');
  enter('EB05-021');add();
  expect(screen.getByRole('alert').textContent).toContain('selected target');
 });
 it('marks a selected catalog card that has zero copies in the current deck',()=>{
  render(<Harness/>);
  enter('EB01-002');add();
  expect(screen.getByText(/0 in deck/)).toBeTruthy();
 });
 it('disables editing while a simulation is running',()=>{
  render(<Harness disabled/>);
  expect((input() as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole('button',{name:'Add'}) as HTMLButtonElement).disabled).toBe(true);
 });
});
