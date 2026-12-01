import {afterEach,describe,expect,it,vi} from 'vitest';
import {defaultConfig,sameExperiment} from './engine';
import {configForRun,freshSeed} from './random';
afterEach(()=>vi.unstubAllGlobals());
describe('Fresh and fixed run seeds',()=>{
 it('uses browser cryptographic randomness',()=>{const getRandomValues=vi.fn((a:Uint32Array)=>{a[0]=123;return a;});vi.stubGlobal('crypto',{getRandomValues});expect(freshSeed()).toBe(123);expect(getRandomValues).toHaveBeenCalledOnce();});
 it('avoids immediately repeating the previous seed including wraparound',()=>{vi.stubGlobal('crypto',{getRandomValues:(a:Uint32Array)=>{a[0]=4294967295;return a;}});expect(freshSeed(4294967295)).toBe(0);});
 it('preserves an explicit fixed seed and clones the deck',()=>{const c={...defaultConfig,randomSeed:false,seed:42};const used=configForRun(c);expect(used.seed).toBe(42);expect(used.counts).not.toBe(c.counts);});
 it('fresh seeds do not mark the same experiment stale',()=>{expect(sameExperiment({...defaultConfig,seed:1},{...defaultConfig,seed:2})).toBe(true);expect(sameExperiment({...defaultConfig,randomSeed:false,seed:1},{...defaultConfig,randomSeed:false,seed:2})).toBe(false);expect(sameExperiment(defaultConfig,{...defaultConfig,order:'second'})).toBe(false);});
});
