import {configError,goalTurn,seededRandom,trial,wilson,type Config,type Trial} from './engine';
self.onmessage=(event:MessageEvent<Config>)=>{
 const config=event.data;const error=configError(config);if(error){self.postMessage({type:'error',error});return;}
 try{
 const start=performance.now(),rng=seededRandom(config.seed),hits=Array(6).fill(0),ready=Array(6).fill(0),sample:Trial[]=[],trialSeeds=new Uint32Array(config.runs);let mulligans=0;
 for(let i=0;i<config.runs;i++){
 trialSeeds[i]=rng.state();const outcome=trial(config,rng,i<6,goalTurn(config));outcome.hits.forEach((hit,turn)=>{if(hit)hits[turn]++;});outcome.ready.forEach((hit,turn)=>{if(hit)ready[turn]++;});if(outcome.mulligan)mulligans++;if(i<6)sample.push(outcome);
 if((i+1)%1000===0)self.postMessage({type:'progress',done:i+1});
 }
 (self.postMessage as (message:unknown,transfer:Transferable[])=>void)({type:'result',result:{config,n:config.runs,hits,ready,mulligans,sample,trialSeeds,interval:wilson(hits[goalTurn(config)-1],config.runs),elapsed:performance.now()-start}},[trialSeeds.buffer]);
 }catch(error){self.postMessage({type:'error',error:error instanceof Error?error.message:'Simulation failed.'});}
};
