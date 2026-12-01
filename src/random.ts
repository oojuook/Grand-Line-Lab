import type {Config} from './engine';
export function freshSeed(previous?:number){const bytes=new Uint32Array(1);globalThis.crypto.getRandomValues(bytes);return bytes[0]===previous?(bytes[0]+1)>>>0:bytes[0];}
export function configForRun(config:Config,previousSeed?:number){return{...structuredClone(config),seed:config.randomSeed?freshSeed(previousSeed):config.seed};}
