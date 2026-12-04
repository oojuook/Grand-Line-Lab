import { describe, expect, it } from 'vitest';
import { cards, byId, originalCounts, deckSize, targetCount, targetIds } from './cards';
import { configError, defaultConfig, deckFor, donAt, drawsAt, goalTurn, type Config } from './engine';
import { exactNatural } from './server/exact';
import { eligible, seededRandom, simulate, trial } from './server/engine-run';

const config = (patch: Partial<Config> = {}): Config => ({ ...defaultConfig, counts: { ...originalCounts }, mode: 'natural', mulligan: false, ...patch });
const miss = (copies: number, draws: number) => {
  let numerator = 1, denominator = 1;
  for (let i = 0; i < draws; i++) { numerator *= 50 - copies - i; denominator *= 50 - i; }
  return numerator / denominator;
};
const missFor = (total:number,copies:number,draws:number)=>{let value=1;for(let i=0;i<draws;i++)value*=(total-copies-i)/(total-i);return value;};
const binom=(n:number,k:number)=>{let value=1;for(let i=1;i<=k;i++)value=value*(n-k+i)/i;return value;};
// Encode a specified permutation as Fisher–Yates choices, without replacing engine code.
function shuffleChoices(input: string[], desired: string[]) {
  const work = [...input], choices: number[] = [];
  for (let i = work.length - 1; i > 0; i--) {
    const j = work.lastIndexOf(desired[i], i);
    if (j < 0) throw new Error('Invalid fixture permutation');
    choices.push((j + 0.25) / (i + 1));
    [work[i], work[j]] = [work[j], work[i]];
  }
  expect(work).toEqual(desired);
  return choices;
}
function arranged(prefix: string[], counts = originalCounts) {
  const rest = deckFor(counts);
  for (const id of prefix) {
    const index = rest.indexOf(id);
    if (index < 0) throw new Error(`Fixture overuses ${id}`);
    rest.splice(index, 1);
  }
  return [...prefix, ...rest];
}
function sequence(values: number[]) {
  let index = 0;
  return () => {
    if (index >= values.length) throw new Error('Unexpected random call');
    return values[index++];
  };
}
const filler = ['OP18-047', 'OP18-047', 'ST25-002', 'ST25-002'];
const life = ['ST25-005', 'ST25-005', 'ST25-004', 'ST25-004', 'OP09-051'];
const searcherFive = ['OP09-056', 'OP09-056', 'OP18-047', 'ST25-002', 'ST25-002'];

describe('exact natural probabilities', () => {
  it('four copies, first turn 3: independently computed hypergeometric values', () => {
    expect(targetCount('EB05-021', originalCounts)).toBe(4);
    expect(exactNatural(config())).toBeCloseTo(1 - miss(4, 7), 14);
    expect(exactNatural(config())).toBeCloseTo(0.4641, 4);
    expect(exactNatural(config({ mulligan: true }))).toBeCloseTo(1 - miss(4, 5) * miss(4, 7), 14);
    expect(exactNatural(config({ mulligan: true }))).toBeCloseTo(0.6533, 4);
  });
  it.each(['EB05-021', 'ST25-001', 'alvida-any'])('target option %s has the right copy count and exact probability', target => {
    const copies = target === 'EB05-021' ? 4 : target === 'ST25-001' ? 2 : 6;
    expect(targetCount(target, originalCounts)).toBe(copies);
    expect(exactNatural(config({ target }))).toBeCloseTo(1 - miss(copies, 7), 14);
    for (const id of targetIds(target)) {
      const desired = arranged([id]);
      expect(trial(config({ target }), sequence(shuffleChoices(deckFor(originalCounts), desired)), false, 1).hits).toEqual([true]);
    }
  });
  it('computes an exact Stage-aware keep-card reference and independently checks it by Monte Carlo', () => {
    const exact = config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, runs: 20000, seed: 314159 });
    const keepCopies = 4 + 4 + 2 + 2;
    const targetCopies = 4;
    const fillerCopies = 50 - targetCopies - keepCopies;
    const notKept = [binom(keepCopies, 0) * binom(fillerCopies, 5), binom(keepCopies, 1) * binom(fillerCopies, 4)].reduce((a, b) => a + b, 0);
    const notKeptProbability = notKept / binom(50, 5);
    const noTargetProbability = miss(targetCopies, 5);
    const redrawSuccess = 1 - miss(targetCopies, 7);
    const keptWithoutTargetSuccess = 1 - missFor(45, targetCopies, 2);
    const expected = (1 - noTargetProbability) + (noTargetProbability - notKeptProbability) * keptWithoutTargetSuccess + notKeptProbability * redrawSuccess;
    expect(exactNatural(exact)).toBeCloseTo(expected, 14);
    const sampled = config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, runs: 50000, seed: 271828 });
    const result = simulate(sampled);
    expect(Math.abs(result.hits[2] / result.n - exactNatural(sampled))).toBeLessThan(0.005);
  });
  it('computes an exact custom-anchor keep-card reference', () => {
    const c = config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, keepCardIds: ['OP09-048'], runs: 20000, seed: 314159 });
    const targetCopies = 4, builtinKeepCopies = 4 + 4 + 2 + 2, customKeepCopies = 4;
    const fillerCopies = 50 - targetCopies - builtinKeepCopies - customKeepCopies;
    // A redraw requires no selected custom anchor and fewer than two built-in keep cards.
    const notKeptProbability = (binom(builtinKeepCopies, 0) * binom(fillerCopies, 5) + binom(builtinKeepCopies, 1) * binom(fillerCopies, 4)) / binom(50, 5);
    const noTargetProbability = miss(targetCopies, 5);
    const expected = (1 - noTargetProbability) + (noTargetProbability - notKeptProbability) * (1 - missFor(45, targetCopies, 2)) + notKeptProbability * (1 - miss(targetCopies, 7));
    expect(exactNatural(c)).toBeCloseTo(expected, 14);
  });
  it('agrees with an independent custom-anchor Monte Carlo run', () => {
    const c = config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, keepCardIds: ['OP09-048'], runs: 50000, seed: 271828 });
    expect(Math.abs(simulate(c).hits[2] / c.runs - exactNatural(c))).toBeLessThan(0.005);
  });
  it('treats a zero-copy custom keep card as absent from both the formula and replay trials', () => {
    const shared = { mode: 'natural' as const, mulligan: true, keepRule: 'searchers' as const, keepSearchers: 2, runs: 1000, seed: 271828 };
    const withZeroCopyAnchor = config({ ...shared, keepCardIds: ['EB01-002'] });
    const withoutAnchor = config({ ...shared, keepCardIds: [] });
    expect(exactNatural(withZeroCopyAnchor)).toBeCloseTo(exactNatural(withoutAnchor), 14);
    const result = simulate(withZeroCopyAnchor);
    expect(result.sample.every(trial => trial.initialCustomKeepCards === 0)).toBe(true);
  });
  it('does not double-count a target selected as a custom keep card', () => {
    const withTargetCustom = config({ target: 'OP09-048', mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, keepCardIds: ['OP09-048'] });
    const withoutCustom = { ...withTargetCustom, keepCardIds: [] };
    expect(exactNatural(withTargetCustom)).toBeCloseTo(exactNatural(withoutCustom), 14);
    const t = trial(withTargetCustom, sequence(shuffleChoices(deckFor(originalCounts), arranged(['OP09-048', ...filler, ...life]))), true, 0);
    expect(t.initialKeepCards).toBe(0);
    expect(t.initialCustomKeepCards).toBe(0);
    expect(t.mulligan).toBe(false);
  });
  it('does not count target copies as non-target keep cards in the exact formula', () => {
    const c = config({ target: 'EB02-031', mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, runs: 20000, seed: 314159 });
    const targetCopies = 2, nonTargetKeepCards = 8 + 2, fillerCopies = 50 - targetCopies - nonTargetKeepCards;
    const notKeptProbability = (binom(nonTargetKeepCards, 0) * binom(fillerCopies, 5) + binom(nonTargetKeepCards, 1) * binom(fillerCopies, 4)) / binom(50, 5);
    const noTargetProbability = miss(targetCopies, 5);
    const expected = (1 - noTargetProbability) + (noTargetProbability - notKeptProbability) * (1 - missFor(45, targetCopies, 2)) + notKeptProbability * (1 - miss(targetCopies, 7));
    expect(exactNatural(c)).toBeCloseTo(expected, 14);
    expect(Math.abs(simulate(c).hits[2] / c.runs - expected)).toBeLessThan(0.01);
  });
  it.each(['first', 'second'] as const)('all turn checkpoints and extra draws: %s', order => {
    for (let turn = 1; turn <= 6; turn++) for (let extraDraws = 0; extraDraws <= 3; extraDraws++) {
      for (const mulligan of [false, true]) {
        const c = config({ order, turn, extraDraws, mulligan });
        const expectedMiss = miss(4, 5 + (order === 'first' ? turn - 1 : turn) + turn * extraDraws);
        expect(exactNatural(c)).toBeCloseTo(1 - expectedMiss * (mulligan ? miss(4, 5) : 1), 14);
      }
    }
  });
});

describe('setup, turn order and full mulligan', () => {
  it('builds 50 cards, deals 5 opening and 5 Life with exact multiplicity conservation', () => {
    expect(deckSize(originalCounts)).toBe(50);
    expect(deckFor(originalCounts)).toHaveLength(50);
    const t = trial(config(), seededRandom(12), true, 0);
    expect(t.opening).toHaveLength(5);
    expect(t.life).toHaveLength(5);
    expect(t.finalHand).toEqual(t.opening);
    const desired = arranged([...filler, 'OP09-051', ...life]);
    const fixed = trial(config(), sequence(shuffleChoices(deckFor(originalCounts), desired)), false, 0);
    expect(fixed.opening).toEqual(desired.slice(0, 5));
    expect(fixed.life).toEqual(desired.slice(5, 10));
    expect([...fixed.finalHand, ...fixed.life, ...desired.slice(10)].sort()).toEqual(deckFor(originalCounts).sort());
  });
  it.each(['first', 'second'] as const)('%s has correct DON, natural draws, and DON endpoint mapping', order => {
    expect(Array.from({ length: 6 }, (_, i) => donAt(i + 1, order))).toEqual(order === 'first' ? [1, 3, 5, 7, 9, 10] : [2, 4, 6, 8, 10, 10]);
    for (let turn = 1; turn <= 6; turn++) {
      expect(drawsAt(turn, order)).toBe(order === 'first' ? turn - 1 : turn);
      const t = trial(config({ order }), seededRandom(91), true, turn);
      expect(t.finalHand).toHaveLength(5 + drawsAt(turn, order));
      expect(t.steps.filter(s => s.label === 'Draw phase')).toHaveLength(drawsAt(turn, order));
    }
    for (let don = 1; don <= 10; don++) {
      const expected = [1, 2, 3, 4, 5, 6].find(t => (order === 'first' ? Math.min(10, 2 * t - 1) : Math.min(10, 2 * t)) >= don)!;
      expect(goalTurn(config({ endpoint: 'don', don, order }))).toBe(expected);
    }
  });
  it('returns all five misses before reshuffling all 50; deals Life only after replacement', () => {
    const initial = arranged([...filler, 'OP09-051', ...life]);
    const returned = [...initial.slice(5), ...initial.slice(0, 5)];
    // All five original cards can reappear: a partial/deck-only redraw cannot produce this fixture.
    const replacement = arranged([...initial.slice(0, 5), 'EB05-021', ...life.slice(0, 4)]);
    const rng = sequence([...shuffleChoices(deckFor(originalCounts), initial), ...shuffleChoices(returned, replacement)]);
    const t = trial(config({ mulligan: true }), rng, true, 0);
    expect(t.mulligan).toBe(true);
    expect(t.opening).toEqual(initial.slice(0, 5));
    expect(t.life).toEqual(replacement.slice(5, 10));
    expect(t.steps[0].label).toBe('Shuffle & opening draw');
    expect(t.steps.some(s=>s.label==='Full mulligan')).toBe(true);
  });
  it('keeps an opening target without consuming a second shuffle', () => {
    const desired = arranged(['EB05-021', ...filler]);
    const t = trial(config({ mulligan: true }), sequence(shuffleChoices(deckFor(originalCounts), desired)), true, 1);
    expect(t.mulligan).toBe(false);
    expect(t.hits).toEqual([true]);
  });
  it('keeps with two duplicate searchers and counts Emptee Bluffs Island toward the threshold', () => {
    const t = trial(config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, turn: 0 }), sequence(shuffleChoices(deckFor(originalCounts), arranged([...searcherFive, ...life]))), true, 0);
    expect(t.initialSearchers).toBe(2);
    expect(t.initialKeepCards).toBe(2);
    expect(t.mulligan).toBe(false);
    expect(t.opening).toEqual(searcherFive);
    expect(t.steps.find(s => s.label === 'Opening hand review')!.detail).toContain('2-card threshold is met');
    const stageInitial = ['OP09-060', 'OP09-056', 'OP18-047', 'ST25-002', 'ST25-002'];
    const withStage = trial(config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, turn: 0 }), sequence(shuffleChoices(deckFor(originalCounts), arranged([...stageInitial, ...life]))), true, 0);
    expect(withStage.initialSearchers).toBe(1);
    expect(withStage.initialKeepCards).toBe(2);
    expect(withStage.mulligan).toBe(false);
    expect(withStage.steps.find(s => s.label === 'Opening hand review')!.detail).toContain('Emptee Bluffs Island');
    const oneStageInitial = ['OP09-060', 'OP18-047', 'ST25-002', 'ST25-002', 'ST25-005'];
    const stageDeck = arranged([...oneStageInitial, ...life]);
    const stageReturned = [...stageDeck.slice(5), ...stageDeck.slice(0, 5)];
    const stageReplacement = arranged([...filler, 'OP09-051', ...life]);
    const oneStage = trial(config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, turn: 0 }), sequence([...shuffleChoices(deckFor(originalCounts), stageDeck), ...shuffleChoices(stageReturned, stageReplacement)]), true, 0);
    expect(oneStage.initialKeepCards).toBe(1);
    expect(oneStage.mulligan).toBe(true);
  });
  it('keeps a selected custom card even when it is below the built-in threshold', () => {
    const customInitial = ['OP09-048', 'OP18-047', 'ST25-002', 'ST25-002', 'ST25-005'];
    const t = trial(config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, keepCardIds: ['OP09-048'], turn: 0 }), sequence(shuffleChoices(deckFor(originalCounts), arranged([...customInitial, ...life]))), true, 0);
    expect(t.initialSearchers).toBe(0);
    expect(t.initialKeepCards).toBe(1);
    expect(t.initialCustomKeepCards).toBe(1);
    expect(t.mulligan).toBe(false);
    expect(t.opening).toEqual(customInitial);
    expect(t.steps.find(s => s.label === 'Opening hand review')!.detail).toContain('Your selected keep card Dracule Mihawk is present');
    expect(t.steps.find(s => s.label === 'Opening hand review')!.detail).toContain('even if the built-in threshold is not met');
  });
  it('uses one full redraw when fewer than the selected keep-card count is present', () => {
    const initial = ['OP09-056', 'OP09-057', 'OP18-047', 'ST25-002', 'ST25-002'];
    const initialDeck = arranged([...initial, ...life]);
    const returned = [...initialDeck.slice(5), ...initialDeck.slice(0, 5)];
    const replacement = arranged(['OP09-048', ...filler, ...life]);
    const rng = sequence([...shuffleChoices(deckFor(originalCounts), initialDeck), ...shuffleChoices(returned, replacement)]);
    const t = trial(config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 3, turn: 0 }), rng, true, 0);
    expect(t.initialSearchers).toBe(2);
    expect(t.initialKeepCards).toBe(2);
    expect(t.mulligan).toBe(true);
    expect(t.opening).toEqual(replacement.slice(0, 5));
    expect(t.steps.some(s => s.label === 'Full-hand redraw')).toBe(true);
  });
  it('target presence overrides even a five-card threshold and natural-only mode still counts keep cards', () => {
    const targetHand = arranged(['EB05-021', ...filler, ...life]);
    const kept = trial(config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 5, turn: 0 }), sequence(shuffleChoices(deckFor(originalCounts), targetHand)), true, 0);
    expect(kept.initialSearchers).toBe(0);
    expect(kept.initialKeepCards).toBe(0);
    expect(kept.mulligan).toBe(false);
    const targetSearcherHand = arranged(['EB02-031', ...filler, ...life]);
    const targetSearcher = trial(config({ target: 'EB02-031', mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, turn: 0 }), sequence(shuffleChoices(deckFor(originalCounts), targetSearcherHand)), true, 0);
    expect(targetSearcher.initialSearchers).toBe(0);
    expect(targetSearcher.initialKeepCards).toBe(0);
    expect(targetSearcher.mulligan).toBe(false);
    const natural = trial(config({ mode: 'natural', mulligan: true, keepRule: 'searchers', keepSearchers: 2, turn: 0 }), sequence(shuffleChoices(deckFor(originalCounts), arranged([...searcherFive, ...life]))), true, 0);
    expect(natural.initialSearchers).toBe(2);
    expect(natural.initialKeepCards).toBe(2);
    expect(natural.mulligan).toBe(false);
  });
});

describe('seeded reproducibility and Monte Carlo', () => {
  it('same seed reproduces RNG and trial; different seeds differ', () => {
    const a = seededRandom(123), b = seededRandom(123);
    const values = Array.from({ length: 100 }, () => a());
    expect(values).toEqual(Array.from({ length: 100 }, () => b()));
    expect(values.every(v => v >= 0 && v < 1)).toBe(true);
    expect(trial(config(), seededRandom(123), true)).toEqual(trial(config(), seededRandom(123), true));
    expect(trial(config(), seededRandom(123)).opening).not.toEqual(trial(config(), seededRandom(124)).opening);
  });
  it.each(['natural', 'search'] as const)('simulation %s reproduces every result except wall-clock timing', mode => {
    const c = config({ mode, runs: 100, seed: 991, mulligan: true });
    const { elapsed: _a, ...a } = simulate(c), { elapsed: _b, ...b } = simulate(c);
    expect(a).toEqual(b);
    expect(a.sample).toHaveLength(6);
    expect(a.hits.slice(3)).toEqual([0, 0, 0]);
  });
  it.each([
    { order: 'first', mulligan: false, target: 'EB05-021' },
    { order: 'first', mulligan: true, target: 'EB05-021' },
    { order: 'second', mulligan: false, target: 'ST25-001' },
    { order: 'second', mulligan: true, target: 'alvida-any' },
  ] as const)('20,000 natural trials agree within one percentage point: %j', patch => {
    const c = config({ ...patch, runs: 20000, seed: 314159 });
    const r = simulate(c);
    expect(Math.abs(r.hits[2] / r.n - exactNatural(c))).toBeLessThan(0.01);
    expect(r.interval[0]).toBeLessThanOrEqual(r.hits[2] / r.n);
    expect(r.interval[1]).toBeGreaterThanOrEqual(r.hits[2] / r.n);
  });
});

describe('exposed search mode only', () => {
  it('eligibility matches every card, excluding both Mr.3 IDs from Mr.3 search', () => {
    for (const card of cards) {
      expect(eligible(card, 'searchHope')).toBe(card.cost >= 4);
      expect(eligible(card, 'searchGuild')).toBe(card.crossGuild);
      expect(eligible(card, 'searchMr3')).toBe((card.crossGuild || card.baroque) && !['OP09-056', 'OP16-056'].includes(card.id));
    }
    expect(eligible(byId['OP09-056'], 'searchMr3')).toBe(false);
    expect(eligible(byId['OP16-056'], 'searchMr3')).toBe(false);
  });
  it.each(['OP09-056', 'OP09-057', 'EB02-031'])('%s searches exactly four, keeps target and bottoms remaining three', source => {
    const desired = arranged([source, ...filler, ...life, ...(source === 'EB02-031' ? ['OP18-047'] : []), 'EB05-021', 'OP16-056', 'OP09-060', 'OP09-051']);
    const t = trial(config({ mode: 'search', order: 'first', reserveLeader: false }), sequence(shuffleChoices(deckFor(originalCounts), desired)), true, source === 'EB02-031' ? 2 : 1);
    expect(t.hits.at(-1)).toBe(true);
    expect(t.finalHand).toContain('EB05-021');
    expect(t.steps.some(s => s.detail.includes('Added Alvida (EB05-021); 3 cards to bottom, not shuffled.'))).toBe(true);
  });
  it('Mr.3 search with both excluded names and two Hope cards adds nothing and bottoms all four', () => {
    const desired = arranged(['OP09-056', ...filler, ...life, 'OP09-056', 'OP16-056', 'EB02-031', 'EB02-031']);
    const t = trial(config({ mode: 'search', turn: 1 }), sequence(shuffleChoices(deckFor(originalCounts), desired)), true, 1);
    expect(t.hits).toEqual([false]);
    expect(t.finalHand).toEqual(filler);
    expect(t.steps.some(s => s.detail === 'No eligible hit; 4 cards to bottom, not shuffled.')).toBe(true);
  });
  it('Stage bottoms two non-target cards, draws two, and retains the acquired target', () => {
    const desired = arranged(['OP09-060', ...filler, ...life, 'EB05-021', 'OP18-047']);
    const t = trial(config({ mode: 'search', turn: 3, reserveLeader: false }), sequence(shuffleChoices(deckFor(originalCounts), desired)), true, 3);
    expect(t.hits).toEqual([true, true, true]);
    expect(t.finalHand).toContain('EB05-021');
    expect(t.steps.filter(s => s.label === 'Emptee Bluffs Island')).toHaveLength(1);
    expect(t.steps.find(s => s.label === 'Emptee Bluffs Island')!.detail).toBe('Bottomed Cabaji + Cabaji; draw 2.');
  });
  it('goal draw checkpoint skips main actions, while main checkpoint can search', () => {
    const desired = arranged(['OP09-057', ...filler, ...life, 'EB05-021']);
    const run = (phase: Config['phase']) => trial(config({ mode: 'search', turn: 1, phase }), sequence(shuffleChoices(deckFor(originalCounts), desired)), true, 1);
    expect(run('draw').hits).toEqual([false]);
    expect(run('draw').steps.some(s => s.label.startsWith('Play '))).toBe(false);
    expect(run('main').hits).toEqual([true]);
  });
  it('no target is played, trashed or bottomed; search never uses support draw actions', () => {
    for (const target of ['EB05-021', 'ST25-001', 'alvida-any']) for (let seed = 0; seed < 150; seed++) {
      const t = trial(config({ target, mode: 'search', reserveLeader: false, mulligan: true }), seededRandom(seed), true);
      expect(t.steps.some(s => s.label === 'Trash after draw')).toBe(false);
      for (const s of t.steps.filter(s => s.label.startsWith('Play '))) {
        expect(targetIds(target)).not.toContain(s.detail);
        expect(['searchMr3', 'searchGuild', 'searchHope', 'stage']).toContain(byId[s.detail].action);
      }
      const firstHit = t.hits.indexOf(true);
      if (firstHit >= 0) {
        expect(t.hits.slice(firstHit).every(Boolean)).toBe(true);
        expect(t.finalHand.some(id => targetIds(target).includes(id))).toBe(true);
      }
    }
  });
});

describe('configuration input errors', () => {
  it.each(['mode', 'order', 'endpoint', 'phase', 'keepRule'] as const)('rejects invalid runtime enum %s before simulation', key => {
    const c = { ...config(), [key]: 'invalid' } as Config;
    expect(configError(c)).toBe('Invalid simulation settings.');
    expect(() => simulate(c)).toThrow('Invalid simulation settings.');
  });
  it.each(['', 'unknown-card', 'toString', '__proto__'])('rejects an unknown target %s even with a supplied positive count', target => {
    const c = config({ target, counts: { ...originalCounts, [target]: 4 } });
    expect(configError(c)).toBe('Choose a target card from this deck.');
    expect(() => simulate(c)).toThrow('Choose a target card from this deck.');
  });
  it('accepts defaults and valid boundary values', () => {
    expect(configError(defaultConfig)).toBe('');
    for (const patch of [{ runs: 100, seed: 0, turn: 1, don: 1, extraDraws: 0 }, { runs: 1000000, seed: 4294967295, turn: 6, don: 10, extraDraws: 3 }]) expect(configError(config(patch))).toBe('');
  });
  it.each([
    ['runs', 99], ['runs', 1000001], ['runs', 100.5], ['runs', NaN],
    ['seed', -1], ['seed', 4294967296], ['seed', 0.5], ['seed', NaN],
    ['turn', 0], ['turn', 7], ['turn', 1.5], ['don', 0], ['don', 11], ['don', 1.5],
    ['extraDraws', -1], ['extraDraws', 4], ['extraDraws', 0.5],
    ['keepSearchers', 0], ['keepSearchers', 6], ['keepSearchers', 2.5], ['keepSearchers', NaN],
  ])('rejects invalid %s=%s and simulate throws the reported error', (key, value) => {
    const c = config({ [key]: value });
    expect(configError(c)).not.toBe('');
    expect(() => simulate(c)).toThrow(configError(c));
  });
  it('validates custom keep-card choices while allowing zero-copy catalog cards', () => {
    expect(configError(config({ keepCardIds: ['EB01-002'] }))).toBe('');
    for (const keepCardIds of [['OP99-999'], ['OP09-042'], ['EB05-021'], ['OP09-048', 'OP09-048']] as string[][]) {
      const c = config({ keepCardIds });
      expect(configError(c)).toMatch(/custom keep cards/);
      expect(() => simulate(c)).toThrow(/custom keep cards/);
    }
  });
  it('rejects non-50 decks, fractional/out-of-range quantities, missing counts and absent targets', () => {
    expect(configError(config({ counts: { ...originalCounts, 'EB05-021': 3 } }))).toMatch(/exactly 50/);
    for (const value of [-1, 5, 2.5]) {
      const counts = { ...originalCounts, 'EB05-021': value, 'ST25-001': 6 - value };
      expect(deckSize(counts)).toBe(50);
      expect(configError(config({ counts }))).toMatch(/whole numbers/);
    }
    const missing = { ...originalCounts };
    delete missing['EB05-021'];
    expect(configError(config({ counts: missing }))).not.toBe('');
    const counts = { ...originalCounts, 'EB05-021': 0, 'ST25-001': 4, 'EB02-031': 4 };
    expect(configError(config({ counts }))).toMatch(/at least one copy/);
  });
});
