import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {readdir, rm} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const entries = ['checkout', 'entitlement', 'owner-access', 'portal', 'replay', 'simulate', 'stripe-webhook'];
const actual = (await readdir('api')).filter(f => f.endsWith('.ts')).sort();
assert.deepEqual(actual, entries.map(e => `${e}.ts`).sort(), 'Only seven public API entries; helpers must stay outside api.');
const outdir = path.resolve('node_modules/.cache/draw-lab-node-smoke');
try {
  const result = await build({entryPoints: [...entries.map(e => `api/${e}.ts`), 'scripts/node-engine-smoke.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['firebase-admin', 'firebase-admin/*', 'stripe'], outdir, outExtension: {'.js': '.mjs'}, metafile: true});
  const inputs = Object.keys(result.metafile.inputs);
  assert(!inputs.some(f => /\.(webp|png|jpe?g|css|svg)$/.test(f) || /src\/(artwork|components|auth)\//.test(f)), 'Node graph cannot import browser resources');
  for (const name of entries) {
    const module = await import(pathToFileURL(path.join(outdir, 'api', `${name}.mjs`)).href);
    assert.equal(typeof module.default, 'function');
  }
  await import(pathToFileURL(path.join(outdir, 'scripts/node-engine-smoke.mjs')).href);
  console.log(`PASS: ${entries.length} Node API bundles imported; ${inputs.length} source inputs checked; firebase-admin/stripe resolved as external runtime dependencies.`);
} finally {await rm(outdir, {recursive: true, force: true});}
