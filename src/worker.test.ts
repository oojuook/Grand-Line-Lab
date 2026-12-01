import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {defaultConfig,simulate,type Config,type Result} from './engine';
const postMessage=vi.fn();const workerScope:{onmessage:((event:MessageEvent<Config>)=>void)|null;postMessage:typeof postMessage}={onmessage:null,postMessage};
beforeAll(async()=>{vi.stubGlobal('self',workerScope);await import('./simulation.worker');});
beforeEach(()=>postMessage.mockClear());afterAll(()=>vi.unstubAllGlobals());
describe('real worker message loop',()=>{
 it('returns the same seeded statistics as direct simulation',()=>{const c={...defaultConfig,runs:100};workerScope.onmessage!({data:c} as MessageEvent<Config>);const message=postMessage.mock.calls.at(-1)![0] as {type:string;result:Result};const expected=simulate(c);expect(message.type).toBe('result');expect(message.result.hits).toEqual(expected.hits);expect(message.result.mulligans).toBe(expected.mulligans);expect(message.result.sample).toEqual(expected.sample);expect(message.result.interval).toEqual(expected.interval);});
 it('emits progress during a thousand-game run',()=>{workerScope.onmessage!({data:{...defaultConfig,runs:1000}} as MessageEvent<Config>);expect(postMessage.mock.calls.some(([m])=>m.type==='progress'&&m.done===1000)).toBe(true);expect(postMessage.mock.calls.at(-1)![0].type).toBe('result');});
 it('rejects invalid input before running',()=>{workerScope.onmessage!({data:{...defaultConfig,runs:0}} as MessageEvent<Config>);expect(postMessage).toHaveBeenCalledWith({type:'error',error:'Choose 100–1,000,000 simulations.'});});
});
