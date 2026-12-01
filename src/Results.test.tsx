// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import {defaultConfig,simulate} from './engine';
import {Results} from './components/Results';
afterEach(cleanup);
describe('Results for the searcher keep rule',()=>{
 it('shows a numeric exact reference and describes kept-versus-redrawn draws',()=>{
  const config={...defaultConfig,mode:'natural' as const,keepRule:'searchers' as const,keepSearchers:2,runs:100,randomSeed:false};
  const result=simulate(config);
  render(<Results result={result} config={config} running={false}/>);
  expect(screen.getByText('Exact natural-draw reference')).toBeTruthy();
  expect(screen.getByText(/target-or-≥2-searcher keep rule/)).toBeTruthy();
  expect(screen.getByText(/Kept hands then draw from 45 remaining cards/)).toBeTruthy();
  expect(screen.getByText(/games used the one allowed full-hand mulligan under the searcher keep rule/)).toBeTruthy();
 });
});
