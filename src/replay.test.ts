import { describe, expect, it, vi } from 'vitest';
import * as engine from './engine';
import { byId, cards, originalCounts, targetIds } from './cards';
import type { Config, Result, Trial } from './engine';

// Runtime contract keeps this test file compilable while the implementation lands.
// Missing planned APIs fail explicitly rather than silently skipping coverage.
type ReplayState = {
  hand: string[]; deck: string[]; life: string[]; field: string[]; trash: string[];
  stage: string | null; donTotal: number; donAvailable: number;
  stageRested: boolean; phase: string; targetInHand: boolean;
};
type AuditedTrial = Trial & { steps: (Trial['steps'][number] & { state?: ReplayState })[] };
type StatefulRandom = (() => number) & { state(): number };
const config = (patch: Partial<Config> = {}): Config => ({
  ...engine.defaultConfig, counts: { ...originalCounts }, runs: 100,
  seed: 4294967295, reserveLeader: false, ...patch,
});
function random(seed: number): StatefulRandom {
  const rng = engine.seededRandom(seed) as StatefulRandom;
  expect(typeof rng.state, 'seededRandom must expose state()').toBe('function');
  return rng;
}
function replay(result: Result, index: number): AuditedTrial {
  const fn = (engine as unknown as { replayTrial?: (r: Result, i: number) => AuditedTrial }).replayTrial;
  expect(typeof fn, 'engine must export replayTrial(result, index)').toBe('function');
  return fn!(result, index);
}
function states(t: Trial): ReplayState[] {
  expect(t.steps.length).toBeGreaterThan(0);
  return (t as AuditedTrial).steps.map(step => {
    expect(step.state, `Missing snapshot at ${step.label}`).toBeDefined();
    return step.state!;
  });
}
const sorted = (ids: string[]) => [...ids].sort();
function audit(t: Trial, c: Config) {
  let retained = false;
  const targets = targetIds(c.target);
  for (const s of states(t)) {
    for (const zone of [s.hand, s.deck, s.life, s.field, s.trash]) expect(Array.isArray(zone)).toBe(true);
    expect(s.stage === null || typeof s.stage === 'string').toBe(true);
    const physical = [...s.hand, ...s.deck, ...s.life, ...s.field, ...s.trash, ...(s.stage === null ? [] : [s.stage])];
    expect(physical).toHaveLength(50);
    expect(sorted(physical)).toEqual(sorted(engine.deckFor(c.counts)));
    // Setup may be audited before Life is dealt; no Life moves after dealing.
    if (s.life.length > 0) expect(s.life).toEqual(t.life);
    expect(s.targetInHand).toBe(s.hand.some(id => targets.includes(id)));
    if (retained) expect(s.targetInHand).toBe(true);
    retained ||= s.targetInHand;
    expect(Number.isInteger(s.donTotal)).toBe(true);
    expect(Number.isInteger(s.donAvailable)).toBe(true);
    expect(s.donAvailable).toBeGreaterThanOrEqual(0);
    expect(s.donAvailable).toBeLessThanOrEqual(s.donTotal);
    expect(s.donTotal).toBeLessThanOrEqual(10);
    expect(typeof s.stageRested).toBe('boolean');
    expect(typeof s.phase).toBe('string');
  }
  expect(states(t).at(-1)!.hand).toEqual(t.finalHand);
}
// Encode an actual permutation; any post-setup RNG call is an unexpected shuffle.
function ordered(prefix: string[]) {
  const rest = engine.deckFor(originalCounts);
  for (const id of prefix) {
    const i = rest.indexOf(id);
    if (i < 0) throw new Error(`Fixture overuses ${id}`);
    rest.splice(i, 1);
  }
  const desired = [...prefix, ...rest], work = engine.deckFor(originalCounts), values: number[] = [];
  for (let i = work.length - 1; i > 0; i--) {
    const j = work.lastIndexOf(desired[i], i);
    values.push((j + 0.25) / (i + 1));
    [work[i], work[j]] = [work[j], work[i]];
  }
  let calls = 0;
  return () => {
    if (calls >= values.length) throw new Error('Search unexpectedly reshuffled');
    return values[calls++];
  };
}
const filler = ['OP18-047', 'OP18-047', 'ST25-002', 'ST25-002'];
const life = ['ST25-005', 'ST25-005', 'ST25-004', 'ST25-004', 'OP09-051'];

describe('32-bit replay RNG state', () => {
  it('remains reproducible beyond the unwrapped Number safe-integer boundary', () => {
    const rng = random(0xffffffff);
    let state = 0xffffffff;
    for (let i = 0; i < 6000000; i++) {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const expected = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      const actual = rng();
      if (actual !== expected || rng.state() !== state) {
        throw new Error(`RNG diverged at draw ${i + 1}: state ${rng.state()}, expected ${state}`);
      }
    }
    expect(rng.state()).toBe(state);
  });
  it.each([0, 1, 0x80000000, 0xffffffff])('wraps each draw and resumes exactly, seed=%s', seed => {
    const rng = random(seed), twin = random(seed);
    expect(rng.state()).toBe(seed >>> 0);
    let expected = seed >>> 0;
    for (let i = 0; i < 100000; i++) {
      expected = (expected + 0x6d2b79f5) >>> 0;
      const value = rng();
      expect(value).toBe(twin());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      expect(rng.state()).toBe(expected);
      if (i % 997 === 0) {
        const saved = rng.state();
        expect(rng.state()).toBe(saved); // inspection must not consume RNG
        const resumed = random(saved), continuation = random(saved);
        for (let j = 0; j < 12; j++) expect(resumed()).toBe(continuation());
        expect(resumed()).toBe(random(continuation.state())());
      }
    }
  });
});

describe('batch trial replay', () => {
  it.each([
    { mode: 'natural', runs: 100, phase: 'draw', order: 'first', endpoint: 'turn', turn: 3 },
    { mode: 'search', runs: 100, phase: 'main', order: 'second', endpoint: 'don', don: 7 },
    { mode: 'search', runs: 1000, phase: 'draw', order: 'first', endpoint: 'turn', turn: 6, extraDraws: 3 },
  ] as const)('every selected trial matches independently accumulated batch statistics: %j', patch => {
    const c = config({ ...patch, mulligan: true }), result = engine.simulate(c);
    const seeds = (result as Result & { trialSeeds?: Uint32Array }).trialSeeds;
    expect(seeds).toBeInstanceOf(Uint32Array);
    expect(seeds).toHaveLength(c.runs);
    const rng = random(c.seed), hits = Array(6).fill(0), ready = Array(6).fill(0);
    let mulligans = 0;
    for (let i = 0; i < c.runs; i++) {
      expect(seeds![i], `state BEFORE trial ${i}`).toBe(rng.state());
      const independent = engine.trial(c, rng, true, engine.goalTurn(c));
      const selected = replay(result, i);
      expect(selected).toEqual(independent);
      expect(selected.hits).toHaveLength(engine.goalTurn(c));
      independent.hits.forEach((yes, turn) => { if (yes) hits[turn]++; });
      independent.ready.forEach((yes, turn) => { if (yes) ready[turn]++; });
      if (independent.mulligan) mulligans++;
      if (i < 6) expect(selected).toEqual(result.sample[i]);
      if (i % 97 === 0 || i === c.runs - 1) audit(selected, c);
    }
    expect(result.hits).toEqual(hits);
    expect(result.ready).toEqual(ready);
    expect(result.mulligans).toBe(mulligans);
    const before = JSON.stringify(result);
    expect(replay(result, c.runs - 1)).toEqual(replay(result, c.runs - 1));
    expect(JSON.stringify(result)).toBe(before);
  });
});

describe('audited physical zones and immutable history', () => {
  it.each(['EB05-021', 'ST25-001', 'alvida-any'])('conserves duplicate copies and retains target %s', target => {
    const c = config({ target, mulligan: true, turn: 6, extraDraws: 3 });
    for (let seed = 0; seed < 100; seed++) audit(engine.trial(c, engine.seededRandom(seed), true, 6), c);
  });
  it('snapshot arrays are detached from later snapshots and returned trial arrays', () => {
    const t = engine.trial(config({ turn: 6 }), engine.seededRandom(91), true, 6);
    const snapshots = states(t), saved = snapshots.map(s => JSON.stringify(s));
    t.finalHand.push('sentinel'); t.opening.push('sentinel'); t.life.push('sentinel');
    expect(snapshots.map(s => JSON.stringify(s))).toEqual(saved);
    for (let i = 0; i < snapshots.length; i++) {
      const s = snapshots[i];
      for (const zone of ['hand', 'deck', 'life', 'field', 'trash'] as const) {
        for (let j = i + 1; j < snapshots.length; j++) expect(s[zone]).not.toBe(snapshots[j][zone]);
      }
    }
  });
  it('hidden Life targets never count as hand hits', () => {
    const c = config({ mode: 'natural', mulligan: false, turn: 1 });
    const t = engine.trial(c, ordered([...filler, 'OP09-051', 'EB05-021', ...life.slice(0, 4)]), true, 1);
    audit(t, c);
    expect(t.life).toContain('EB05-021');
    expect(t.finalHand).not.toContain('EB05-021');
    expect(t.hits).toEqual([false]);
    expect(states(t).every(s => !s.targetInHand)).toBe(true);
  });
  it.each(['OP09-056', 'OP09-057', 'EB02-031'])('%s bottoms unchosen search cards without touching remaining deck order', source => {
    const c = config({ mulligan: false, turn: 2 });
    const t = engine.trial(c, ordered([source, ...filler, ...life, ...(source === 'EB02-031' ? ['OP18-047'] : []), 'EB05-021', 'OP16-056', 'OP09-060', 'OP09-051']), true, source === 'EB02-031' ? 2 : 1);
    audit(t, c);
    const ss = states(t), index = t.steps.findIndex(s => s.label.endsWith(' search'));
    expect(index).toBeGreaterThan(0);
    const before = ss[index - 1], after = ss[index];
    expect(after.deck.slice(0, before.deck.length - 4)).toEqual(before.deck.slice(4));
    expect(sorted(after.deck.slice(-3))).toEqual(sorted(before.deck.slice(0, 4).filter(id => id !== 'EB05-021')));
    expect(after.hand).toContain('EB05-021');
  });
  it('preserves existing eligibility rules for every original card', () => {
    for (const card of cards) {
      expect(engine.eligible(card, 'searchHope')).toBe(card.cost >= 4);
      expect(engine.eligible(card, 'searchGuild')).toBe(card.crossGuild);
      expect(engine.eligible(card, 'searchMr3')).toBe((card.crossGuild || card.baroque) && !['OP09-056', 'OP16-056'].includes(card.id));
    }
    expect(engine.eligible(byId['OP16-056'], 'searchMr3')).toBe(false);
  });
});


describe('worker replay seed parity', () => {
  it.each([100, 1000])('worker transfers all pre-trial seeds and replays identically (%s games)', async runs => {
    const messages: { type: string; result?: Result; done?: number }[] = [];
    const postMessage = vi.fn((message: { type: string; result?: Result; done?: number }, transfer?: Transferable[]) => {
      // Model the real postMessage transfer: receiver owns a live buffer,
      // worker's transferred buffer is detached.
      messages.push(structuredClone(message, { transfer: transfer ?? [] }));
    });
    const scope: { onmessage: ((event: MessageEvent<Config>) => void) | null; postMessage: typeof postMessage } = { onmessage: null, postMessage };
    vi.resetModules(); // worker.test may already have loaded the module with another self
    vi.stubGlobal('self', scope);
    try {
      await import('./simulation.worker');
      const c = config({ runs, turn: 6, mulligan: true, order: 'second' });
      scope.onmessage!({ data: c } as MessageEvent<Config>);
      const message = messages.at(-1)!;
      expect(message.type).toBe('result');
      const received = message.result!, direct = engine.simulate(c);
      const seeds = (received as Result & { trialSeeds?: Uint32Array }).trialSeeds;
      expect(seeds).toBeInstanceOf(Uint32Array);
      expect(seeds).toHaveLength(runs);
      expect(seeds).toEqual((direct as Result & { trialSeeds?: Uint32Array }).trialSeeds);
      const { elapsed: _workerTime, ...workerResult } = received;
      const { elapsed: _directTime, ...directResult } = direct;
      expect(workerResult).toEqual(directResult);
      const transfer = postMessage.mock.calls.at(-1)![1];
      expect(transfer).toHaveLength(1);
      expect((transfer![0] as ArrayBuffer).byteLength).toBe(0);
      for (let i = 0; i < runs; i++) {
        expect(replay(received, i)).toEqual(replay(direct, i));
        if (i < 6) expect(replay(received, i)).toEqual(received.sample[i]);
      }
      if (runs === 1000) expect(messages.some(m => m.type === 'progress' && m.done === 1000)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
