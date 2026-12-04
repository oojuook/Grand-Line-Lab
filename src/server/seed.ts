import {createHmac} from 'node:crypto';
import type {Config} from '../engine';

// Domain-separated server-only derivation. The public seed labels the experiment,
// not the internal RNG state. Rotation/version changes affect NEW runs only;
// stored internal seeds/chunks keep previous replays reproducible.
export const SIMULATION_SEED_VERSION = 'grand-line-lab/run-seed/v1';
export function freshSeed(previous?: number) {
  const bytes = new Uint32Array(1);
  globalThis.crypto.getRandomValues(bytes);
  return bytes[0] === previous ? (bytes[0] + 1) >>> 0 : bytes[0];
}
export function configForRun(config: Config, identity: {uid: string; secret: string}, previousSeed?: number): Config {
  if (!identity.uid || identity.secret.length < 32) throw new Error('Server seed identity/secret is required.');
  let seed: number;
  if (config.randomSeed === false) {
    seed = createHmac('sha256', identity.secret).update(JSON.stringify([SIMULATION_SEED_VERSION, identity.uid, config.seed])).digest().readUInt32BE(0);
    // Avoid even a coincidental public/internal seed equality.
    if (seed === config.seed) seed = (seed ^ 0x9e3779b9) >>> 0;
  } else seed = freshSeed(previousSeed ?? config.seed);
  return {...structuredClone(config), seed};
}
