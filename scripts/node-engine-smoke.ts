import assert from 'node:assert/strict';
import {defaultConfig} from '../src/engine';
import {simulate, seededRandom, trial, trialFromSeed} from '../src/server/engine-run';
const config = {...defaultConfig, runs: 100, randomSeed: false, seed: 314159};
const result = simulate(config);
assert.equal(result.n, 100);
assert.equal(result.trialSeeds?.length, 100);
assert.deepEqual(trialFromSeed(config, result.trialSeeds![0], 3), trial(config, seededRandom(config.seed), true, 3));
console.log('Node simulation + deterministic replay executed without DOM or Vite loaders.');
