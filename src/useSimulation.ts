import {useEffect,useRef,useState} from 'react';
import SimulationWorker from './simulation.worker?worker&inline';
import {configError,type Config,type Result} from './engine';
import {configForRun} from './random';
export function useSimulation(){
 const worker=useRef<Worker|null>(null),lastSeed=useRef<number>();const [result,setResult]=useState<Result|null>(null),[running,setRunning]=useState(false),[done,setDone]=useState(0),[error,setError]=useState('');
 const cancel=()=>{worker.current?.terminate();worker.current=null;setRunning(false);setDone(0);};
 useEffect(()=>()=>worker.current?.terminate(),[]);
 const run=(config:Config)=>{cancel();setError('');setDone(0);
  try{const used=configForRun(config,lastSeed.current??config.seed);const problem=configError(used);if(problem){setError(problem);return;}const next=new SimulationWorker();worker.current=next;lastSeed.current=used.seed;setRunning(true);
   next.onmessage=({data})=>{if(next!==worker.current)return;if(data.type==='progress')setDone(data.done);if(data.type==='result'){setResult(data.result);setDone(data.result.n);setRunning(false);next.terminate();worker.current=null;}if(data.type==='error'){setError(data.error);cancel();}};
   next.onerror=()=>{setError('The simulation worker could not run. Please retry in a current browser.');cancel();};next.postMessage(used);
  }catch{setError('Your browser could not start the random simulation. Try a current version of Chrome, Safari, Firefox or Edge.');cancel();}
 };
 return{result,running,done,error,run,cancel,clearError:()=>setError('')};
}
