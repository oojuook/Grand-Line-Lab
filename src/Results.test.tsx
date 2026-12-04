// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {Blob as NodeBlob} from 'node:buffer';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {defaultConfig} from './engine';
import {simulate} from './server/engine-run';
import {exactNatural} from './server/exact';
import {Results} from './components/Results';
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('Results for the card-count keep rule',()=>{
 it('shows a numeric exact reference and describes kept-versus-redrawn draws',()=>{
  const config={...defaultConfig,mode:'natural' as const,keepRule:'searchers' as const,keepSearchers:2,keepCardIds:['OP09-048'],runs:100,randomSeed:false};
  const raw=simulate(config);
  const result={runId:'r_1',config:raw.config,n:raw.n,hits:raw.hits,ready:raw.ready,mulligans:raw.mulligans,interval:raw.interval,elapsed:raw.elapsed,exact:exactNatural(config)};
  render(<Results result={result} config={config} running={false}/>);
  expect(screen.getByText('Exact natural-draw reference')).toBeTruthy();
  expect(screen.getByText(/target-or-≥2-built-in-keep-card rule/)).toBeTruthy();
  expect(screen.getByText(/custom always-keep cards/)).toBeTruthy();
  expect(screen.getByText(/Kept hands then draw from 45 remaining cards/)).toBeTruthy();
  expect(screen.getByText(/games used the one allowed full-hand mulligan under the card-count keep rule/)).toBeTruthy();
 });
});

it('fixed public seed stays accurate in CSV and is not stale until user changes it', async () => {
 const config={...defaultConfig,randomSeed:false,seed:42,runs:100};
 const raw=simulate({...config,seed:123456789}); // private server RNG, not the label
 const result={runId:'r_private',config,n:raw.n,hits:raw.hits,ready:raw.ready,mulligans:raw.mulligans,interval:raw.interval,elapsed:raw.elapsed,exact:null};
 const rendered=render(<Results result={result} config={config} running={false}/>);
 expect(screen.queryByText(/Settings changed/)).toBeNull();
 const originalCreate=URL.createObjectURL, originalRevoke=URL.revokeObjectURL;
 const create=vi.fn((_blob: Blob)=> 'blob:synthetic');
 URL.createObjectURL=create; URL.revokeObjectURL=vi.fn(); vi.stubGlobal('Blob',NodeBlob);
 const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
 try {
  fireEvent.click(screen.getByRole('button',{name:'Export CSV'}));
  const blob=create.mock.calls[0][0] as unknown as NodeBlob;
  const header=(await blob.text()).split('\n')[0];
  const label=JSON.parse(header.slice('# Grand Line Lab settings: '.length));
  expect(label).toEqual(config); expect(label.seed).toBe(42);
  rendered.rerender(<Results result={result} config={{...config,seed:43}} running={false}/>);
  expect(screen.getByText(/Settings changed/)).toBeTruthy();
 } finally {URL.createObjectURL=originalCreate; URL.revokeObjectURL=originalRevoke; click.mockRestore(); vi.unstubAllGlobals();}
});

it('exports public fixed seed without falsely labeling the same experiment stale', async () => {
  const config={...defaultConfig,randomSeed:false,seed:42,runs:100};
  // Route returns public settings while statistics were computed with private RNG.
  const raw=simulate({...config,seed:123456});
  const result={runId:'r_csv',config:structuredClone(config),n:raw.n,hits:raw.hits,ready:raw.ready,mulligans:raw.mulligans,interval:raw.interval,elapsed:raw.elapsed,exact:null};
  let blob: NodeBlob | undefined;
  vi.stubGlobal('Blob',NodeBlob);
  vi.stubGlobal('URL', {createObjectURL: vi.fn((b: NodeBlob)=>{blob=b;return 'blob:synthetic';}),revokeObjectURL:vi.fn()});
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  render(<Results result={result} config={config} running={false}/>);
  expect(screen.queryByText(/Settings changed/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Export CSV'}));
  const csv=await blob!.text();
  const header=csv.split('\n')[0].replace('# Grand Line Lab settings: ','');
  expect(JSON.parse(header)).toEqual(config); expect(JSON.parse(header).seed).toBe(42);
  expect(csv).toContain('turn,total_don,target_in_hand,total_games,probability');
});
