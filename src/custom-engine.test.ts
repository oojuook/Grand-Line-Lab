import { describe, expect, it } from 'vitest';
import { compatible, deckSize, getCard, leaders, libraryCards, originalCounts, selectedCards } from './cards';
import { lifeCount } from './deck';
import { configError, defaultConfig, deckFor, type Config } from './engine';
import { exactNatural } from './server/exact';
import { seededRandom, simulate, trial } from './server/engine-run';

// Real blue catalog records, deliberately excluding all original cards and modeled actions.
const pool = libraryCards.filter(c => compatible(c, 'OP09-042') && !Object.hasOwn(originalCounts, c.id) && !c.action);
function custom(patch: Partial<Config> = {}): Config {
  if (pool.length < 13) throw new Error('Catalog needs thirteen non-original blue main-deck cards');
  const counts = Object.fromEntries(pool.slice(0, 13).map((c, i) => [c.id, i === 12 ? 2 : 4]));
  return { ...defaultConfig, counts, target: pool[0].id, mode: 'natural', mulligan: false, ...patch };
}
// A deterministic actual deck permutation, encoded as Fisher–Yates random choices.
function orderedRng(counts: Record<string, number>, prefix: string[]) {
  const rest = deckFor(counts);
  for (const id of prefix) {
    const i = rest.indexOf(id);
    if (i < 0) throw new Error(`Fixture overuses ${id}`);
    rest.splice(i, 1);
  }
  const desired = [...prefix, ...rest], work = deckFor(counts), choices: number[] = [];
  for (let i = work.length - 1; i > 0; i--) {
    const j = work.lastIndexOf(desired[i], i);
    if (j < 0) throw new Error('Invalid permutation');
    choices.push((j + 0.25) / (i + 1));
    [work[i], work[j]] = [work[j], work[i]];
  }
  let index = 0;
  return () => {
    if (index >= choices.length) throw new Error('Unexpected reshuffle');
    return choices[index++];
  };
}

describe('sparse catalog-backed custom engine', () => {
  it('accepts fifty blue cards without original IDs or explicit zero counts', () => {
    const c = custom();
    expect(configError(c)).toBe('');
    expect(deckSize(c.counts)).toBe(50);
    expect(deckFor(c.counts)).toHaveLength(50);
    expect(selectedCards(c.counts).map(card => card.id).sort()).toEqual(Object.keys(c.counts).sort());
    for (const id of Object.keys(c.counts)) {
      expect(getCard(id)).toBeDefined();
      expect(Object.hasOwn(originalCounts, id)).toBe(false);
    }
    expect(configError({ ...c, leader: undefined })).toBe('');
  });
  it.each([false, true])('natural Monte Carlo agrees with independent hypergeometric probability (mulligan=%s)', mulligan => {
    const c = custom({ mulligan, runs: 20000, seed: 271828, turn: 3 });
    const miss = (n: number) => Array.from({ length: n }, (_, i) => (46 - i) / (50 - i)).reduce((a, b) => a * b, 1);
    const expected = 1 - miss(7) * (mulligan ? miss(5) : 1);
    expect(exactNatural(c)).toBeCloseTo(expected, 14);
    const r = simulate(c);
    expect(Math.abs(r.hits[2] / r.n - expected)).toBeLessThan(0.015);
  });
  it('deals the selected four-Life leader printed Life, not Buggy default five', () => {
    const leader = leaders.find(c => c.life === 4 && c.colors?.includes('blue'));
    expect(leader).toBeDefined();
    const c = custom({ leader: leader!.id });
    expect(configError(c)).toBe('');
    expect(lifeCount(c)).toBe(4);
    const t = trial(c, seededRandom(41), true, 0);
    expect(t.opening).toHaveLength(5);
    expect(t.life).toHaveLength(4);
    expect(t.finalHand).toEqual(t.opening);
    expect(trial(custom({ leader: undefined }), seededRandom(41), true, 0).life).toHaveLength(5);
  });
  it('blocks color mismatch, unknown/non-leader selections, and Leaders in the main deck', () => {
    const c = custom();
    const wrongColor = leaders.find(l => Object.keys(c.counts).some(id => !compatible(getCard(id)!, l.id)))!;
    expect(wrongColor).toBeDefined();
    expect(configError({ ...c, leader: wrongColor.id })).toMatch(/color/i);
    expect(() => simulate({ ...c, leader: wrongColor.id })).toThrow(/color/i);
    for (const leader of ['OP99-999', c.target]) expect(configError({ ...c, leader })).toMatch(/Leader/);
    const counts = { ...c.counts, [c.target]: 3, 'OP09-042': 1 };
    expect(deckSize(counts)).toBe(50);
    expect(configError({ ...c, counts })).toMatch(/main deck/);
    expect(() => simulate({ ...c, counts })).toThrow(/main deck/);
  });
  it('does not infer automatic effects from unmodeled catalog effect text', () => {
    const effectCard = pool.find(c => /draw|look at/i.test(c.effect || ''));
    expect(effectCard).toBeDefined();
    const c = custom();
    const ids = Object.keys(c.counts);
    // Replace one four-copy slot, retaining a separate target.
    delete c.counts[ids[0]];
    c.counts[effectCard!.id] = 4;
    c.target = ids[1];
    expect(configError(c)).toBe('');
    const prefix = [effectCard!.id, ...deckFor(c.counts).filter(id => id !== c.target && id !== effectCard!.id).slice(0, 4)];
    const natural = trial(c, orderedRng(c.counts, prefix), true, 3);
    const search = trial({ ...c, mode: 'search', reserveLeader: false }, orderedRng(c.counts, prefix), true, 3);
    expect(search).toEqual(natural);
    expect(search.steps.some(s => s.label.startsWith('Play ') || /search|Stage draw/.test(s.label))).toBe(false);
  });
  it('activates Emptee Bluffs Island only for a Cross Guild leader', () => {
    const other = leaders.find(c => c.colors?.includes('blue') && !c.crossGuild);
    expect(other).toBeDefined();
    const c: Config = { ...defaultConfig, counts: { ...originalCounts }, mode: 'search', mulligan: false, turn: 1, reserveLeader: false };
    const prefix = ['OP09-060', 'ST25-002', 'ST25-002', 'ST25-005', 'ST25-005', 'OP09-051', 'OP09-051', 'OP09-051', 'OP09-051', 'OP18-047', 'EB05-021'];
    const buggy = trial(c, orderedRng(c.counts, prefix), true, 1);
    expect(buggy.steps.some(s => s.label === 'Stage draw')).toBe(true);
    const alternate = { ...c, leader: other!.id };
    expect(configError(alternate)).toBe('');
    const t = trial(alternate, orderedRng(c.counts, prefix), true, 1);
    expect(t.steps.some(s => s.label === 'Stage draw' || s.detail === 'OP09-060')).toBe(false);
    expect(t.finalHand).toContain('OP09-060');
  });
});
