import {getCard, maxCopies, targetIds} from './cards';
import {defaultConfig, effectiveKeepRule, type Config} from './engine';
import {actionPriority, keepGroups, validKeepGroups, validActionPriority} from './strategies';

// Named decks now snapshot ALL simulation settings. Legacy missing fields use
// defaults, not another user's working settings. No simulation legality required
// for an incomplete/color-incompatible draft, but structure is strictly checked.
export function migrateDeck(value: unknown): Config {
  const d = value as Record<string, unknown>;
  if (!d || getCard(String(d.leader))?.kind !== 'Leader' || !d.counts || typeof d.counts !== 'object' || Array.isArray(d.counts)) throw new Error('Invalid saved deck.');
  for (const [id, n] of Object.entries(d.counts)) {
    const card = getCard(id);
    if (!card || card.kind === 'Leader' || typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > maxCopies(card)) throw new Error('Invalid saved card quantities.');
  }
  if (typeof d.target !== 'string' || !(d.target === 'alvida-any' || getCard(d.target) && getCard(d.target)?.kind !== 'Leader')) throw new Error('Invalid target.');
  const enums: Record<string, unknown[]> = {mode: ['natural', 'search'], order: ['first', 'second'], endpoint: ['turn', 'don'], phase: ['draw', 'main'], keepRule: ['target', 'searchers', 'combinations']};
  for (const [key, values] of Object.entries(enums)) if (d[key] !== undefined && !values.includes(d[key])) throw new Error('Invalid saved simulation settings.');
  for (const key of ['randomSeed', 'mulligan', 'reserveLeader']) if (d[key] !== undefined && typeof d[key] !== 'boolean') throw new Error('Invalid saved simulation settings.');
  for (const [key, min, max] of [['turn', 1, 6], ['don', 1, 10], ['runs', 100, 1000000], ['seed', 0, 4294967295], ['extraDraws', 0, 3], ['keepSearchers', 1, 5]] as const) {
    if (d[key] !== undefined && (typeof d[key] !== 'number' || !Number.isInteger(d[key]) || d[key] < min || d[key] > max)) throw new Error('Invalid saved simulation settings.');
  }
  if (d.keepGroups !== undefined && !validKeepGroups(d.keepGroups)) throw new Error('Invalid saved combination groups.');
  // Legacy invalid action permutations migrate safely to the original default.
  const keepCardIds = Array.isArray(d.keepCardIds) ? [...new Set(d.keepCardIds.filter((id): id is string => typeof id === 'string' && !!getCard(id) && getCard(id)?.kind !== 'Leader' && !targetIds(d.target as string).includes(id)))] : [];
  const migrated = {...structuredClone(defaultConfig), ...d, counts: Object.fromEntries(Object.entries(d.counts).filter(([,n]) => Number(n) > 0)), keepCardIds, keepGroups: keepGroups(d.keepGroups), actionPriority: actionPriority(d.actionPriority)} as Config;
  // Whitelist ensures no unknown record fields are copied to working state/cloud.
  return {leader: migrated.leader, counts: migrated.counts, target: migrated.target, mode: migrated.mode, reserveLeader: migrated.reserveLeader,
    keepRule: effectiveKeepRule(migrated), keepSearchers: migrated.keepSearchers, keepCardIds, keepGroups: migrated.keepGroups, actionPriority: migrated.actionPriority,
    order: migrated.order, endpoint: migrated.endpoint, turn: migrated.turn, don: migrated.don, mulligan: migrated.mulligan, phase: migrated.phase,
    runs: migrated.runs, seed: migrated.seed, randomSeed: migrated.randomSeed ?? true, extraDraws: migrated.extraDraws};
}
export function strictCloudDeck(value: unknown): Config {
  const d = value as Config;
  if (!validActionPriority(d?.actionPriority)) throw new Error('Invalid cloud action priority.');
  return migrateDeck(value);
}
