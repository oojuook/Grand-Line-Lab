import {defaultConfig,exactNatural,simulate,type Config} from '../src/engine';
for(const order of ['first','second'] as const){
 for(const mode of ['natural','search'] as const){
  const config:Config={...defaultConfig,counts:{...defaultConfig.counts},order,mode,runs:100000};
  const result=simulate(config);
  console.log(JSON.stringify({target:config.target,order,mode,turn:3,reserveLeader:config.reserveLeader,runs:result.n,seed:config.seed,probability:result.hits[2]/result.n,exactNatural:exactNatural(config),interval:result.interval}));
 }
}
