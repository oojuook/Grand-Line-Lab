import {afterEach,describe,expect,it,vi} from 'vitest';
import {defaultConfig,sameExperiment} from './engine';
import {configForRun,freshSeed} from './server/seed';
afterEach(()=>vi.unstubAllGlobals());
describe('Server-owned run seeds',()=>{
 it('uses cryptographic randomness',()=>{const getRandomValues=vi.fn((a:Uint32Array)=>{a[0]=123;return a;});vi.stubGlobal('crypto',{getRandomValues});expect(freshSeed()).toBe(123);expect(getRandomValues).toHaveBeenCalledOnce();});
 it('avoids immediately repeating the previous seed including wraparound',()=>{vi.stubGlobal('crypto',{getRandomValues:(a:Uint32Array)=>{a[0]=4294967295;return a;}});expect(freshSeed(4294967295)).toBe(0);});
 it('derives reproducible identity-bound fixed seeds without mutating public config',()=>{
  const c={...defaultConfig,randomSeed:false,seed:42}; const snapshot=structuredClone(c);
  const identity={uid:'user-a',secret:'synthetic-only-secret-at-least-32-characters'};
  const a=configForRun(c,identity), repeat=configForRun(c,identity), b=configForRun(c,{...identity,uid:'user-b'});
  expect(a.seed).toBe(repeat.seed); expect(a.seed).not.toBe(b.seed); expect(a.seed).not.toBe(c.seed);
  expect(configForRun(c,{...identity,secret:identity.secret+'rotated'}).seed).not.toBe(a.seed);
  expect(c).toEqual(snapshot); expect(a.counts).not.toBe(c.counts);
  expect(()=>configForRun(c,{...identity,secret:''})).toThrow();
 });
 it('fresh seeds do not mark the same experiment stale',()=>{expect(sameExperiment({...defaultConfig,seed:1},{...defaultConfig,seed:2})).toBe(true);expect(sameExperiment({...defaultConfig,randomSeed:false,seed:1},{...defaultConfig,randomSeed:false,seed:2})).toBe(false);expect(sameExperiment(defaultConfig,{...defaultConfig,order:'second'})).toBe(false);});
});
