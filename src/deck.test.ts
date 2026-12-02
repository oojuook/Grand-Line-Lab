// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import catalog from './data/catalog.json';
import { cards, catalogMeta, deckSize, getCard, leaders, libraryCards, maxCopies, originalCounts } from './cards';
import { deckText, findCards, parseDeck, readDraft, STORAGE_KEY } from './deck';
import { defaultConfig } from './engine';

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('real catalog integrity', () => {
  it('has >1000 unique base IDs and complete typed records', () => {
    expect(catalog.length).toBeGreaterThan(1000);
    expect(new Set(catalog.map(c => c.id)).size).toBe(catalog.length);
    expect(catalogMeta.uniqueCards).toBe(catalog.length);
    for (const c of catalog) {
      expect(c.id).toMatch(/^(?:(?:OP|ST|EB|PRB)\d{2}|P)-\d{3}$/);
      for (const key of ['name', 'effect', 'trigger', 'image', 'set'] as const) expect(typeof c[key]).toBe('string');
      expect(c.name.length).toBeGreaterThan(0);
      expect(Number.isFinite(c.cost)).toBe(true);
      for (const key of ['colors', 'types'] as const) {
        expect(Array.isArray(c[key])).toBe(true);
        expect(c[key].every(v => typeof v === 'string')).toBe(true);
      }
      expect(c.colors.length).toBeGreaterThan(0);
      expect(['Leader', 'Character', 'Event', 'Stage']).toContain(c.kind);
      for (const key of ['life', 'power'] as const) expect(c[key] === null || Number.isFinite(c[key])).toBe(true);
      if (c.kind === 'Leader') expect(c.life).toBeGreaterThan(0);
      else expect(c.life).toBeNull();
    }
    expect(new Set(libraryCards.map(c => c.id)).size).toBe(libraryCards.length);
    for (const c of catalog) expect(getCard(c.id)?.kind).toBe(c.kind);
  });
  it('counts every category once and preserves the original fifteen / fifty', () => {
    const counts = Object.fromEntries(['Leader', 'Character', 'Event', 'Stage'].map(kind => [kind, catalog.filter(c => c.kind === kind).length]));
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(catalog.length);
    for (const n of Object.values(counts)) expect(n).toBeGreaterThan(0);
    expect(leaders).toEqual(libraryCards.filter(c => c.kind === 'Leader'));
    expect(cards).toHaveLength(15);
    expect(Object.keys(originalCounts)).toHaveLength(15);
    expect(deckSize(originalCounts)).toBe(50);
  });
});

describe('deck text import/export', () => {
  it.each(['4 OP09-056', 'OP09-056 x4', '4x OP09-056', 'op09-056 X4'])('parses %s', text => {
    expect(parseDeck(text)).toEqual({ leader: 'OP09-042', counts: { 'OP09-056': 4 } });
  });
  it('roundtrips the full original deck and a real alternate leader', () => {
    const leader = leaders.find(c => c.id !== 'OP09-042')!;
    expect(leader).toBeDefined();
    const c = { ...defaultConfig, leader: leader.id };
    expect(parseDeck(deckText(c))).toEqual({ leader: c.leader, counts: originalCounts });
    expect(parseDeck('2 OP09-056 # duplicate lines\r\nOP09-056 x2')).toEqual({ leader: 'OP09-042', counts: { 'OP09-056': 4 } });
  });
  it.each(['4 OP99-999', '5 OP09-056', '3 OP09-056\n2 OP09-056', '0 OP09-056', '2 OP09-042', '1 OP09-042\n1 OP09-042', '1 OP09-042\n1 ST03-001'])('rejects invalid import %s', text => {
    expect(() => parseDeck(text)).toThrow();
  });
  it('rejects a malformed negative quantity suffix instead of silently importing one copy', () => {
    expect(() => parseDeck('OP09-056 x-1')).toThrow();
  });
  it('rejects conflicting prefix and suffix quantities rather than silently choosing one', () => {
    expect(() => parseDeck('4 OP09-056 x2')).toThrow();
  });
  it('uses printed copy exceptions rather than a global four-copy ceiling', () => {
    const unlimited = libraryCards.find(c => c.kind !== 'Leader' && maxCopies(c) === 50);
    expect(unlimited).toBeDefined();
    expect(parseDeck(`50 ${unlimited!.id}`).counts[unlimited!.id]).toBe(50);
    expect(() => parseDeck(`51 ${unlimited!.id}`)).toThrow(/limit/);
  });
  it.each(['OP09-056', 'op09056', 'op09 056', 'OP09_056'])('normalizes ID punctuation in search: %s', query => {
    expect(findCards(libraryCards, query).map(c => c.id)).toContain('OP09-056');
  });
});

describe('safe localStorage drafts', () => {
  it.each(['{', 'null', '[]', '{}', JSON.stringify({ leader: 'OP99-999', counts: {} }), JSON.stringify({ leader: 'OP09-042', counts: [] }), ...[5, -1, 1.5, '4'].map(n => JSON.stringify({ leader: 'OP09-042', counts: { 'OP09-056': n } })), JSON.stringify({ leader: 'OP09-042', counts: { 'OP99-999': 4 } }), JSON.stringify({ leader: 'OP09-042', counts: { 'OP09-042': 1 } })])('falls back on corrupt draft %s', raw => {
    localStorage.setItem(STORAGE_KEY, raw);
    expect(readDraft()).toEqual(defaultConfig);
  });
  it('handles denied storage and returns independent fallback copies', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    const draft = readDraft();
    expect(draft).toEqual(defaultConfig);
    draft.counts['OP09-056'] = 0;
    expect(readDraft().counts['OP09-056']).toBe(4);
  });
  it('restores sparse counts and safely defaults an unknown target', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ leader: 'OP09-042', counts: { 'OP09-056': 4 }, target: 'OP99-999', mode: 'invalid' }));
    expect(readDraft()).toEqual({ ...defaultConfig, counts: { 'OP09-056': 4 }, mode: 'natural' });
  });
  it('migrates legacy drafts and normalizes keep-rule settings', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ leader: defaultConfig.leader, counts: originalCounts, mode: 'search', reserveLeader: false }));
    expect(readDraft().keepRule).toBe('target');
    expect(readDraft().keepSearchers).toBe(2);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ leader: defaultConfig.leader, counts: originalCounts, mode: 'natural', keepRule: 'searchers', keepSearchers: 4 }));
    expect(readDraft()).toMatchObject({ mode: 'natural', keepRule: 'searchers', keepSearchers: 4 });
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ leader: defaultConfig.leader, counts: originalCounts, mode: 'search', keepRule: 'searchers', keepSearchers: 2.5, keepCardIds: ['OP09-048', 'OP09-048', 'OP09-042', 'OP99-999', 'EB05-021'] }));
    expect(readDraft().keepSearchers).toBe(2);
    expect(readDraft().keepCardIds).toEqual(['OP09-048']);
  });
});
