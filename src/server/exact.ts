// Server-only exact reference math. The multivariate hypergeometric reference is
// part of the paid product, so it must not ship in the browser bundle: the
// simulation API returns it with an entitled response instead.
import {deckSize} from '../cards';
import {targetCount, targetIds} from '../cards';
import {choose, deckFor, drawsAt, effectiveKeepRule, goalTurn, isBuiltinKeepCard, missProbability, type Config} from '../engine';
import {combinationRedrawProbability, keepGroups} from '../strategies';

export function exactNatural(config: Config, turn = goalTurn(config)) {
  if (deckSize(config.counts) !== 50) throw new Error('The exact reference requires an exactly 50-card deck.');
  const copies = targetCount(config.target, config.counts);
  const n = Math.min(50, 5 + drawsAt(turn, config.order) + turn * config.extraDraws);
  const hitOpening = 1 - missProbability(50, copies, 5);
  const redrawSuccess = 1 - missProbability(50, copies, n);
  if (!config.mulligan) return redrawSuccess;
  if (effectiveKeepRule(config) === 'target') return hitOpening + (1 - hitOpening) * redrawSuccess;
  if (effectiveKeepRule(config) === 'combinations') {
    const redrawProbability = combinationRedrawProbability(config.counts, config.target, keepGroups(config.keepGroups));
    const keptProbability = missProbability(50, copies, 5) - redrawProbability;
    return hitOpening + keptProbability * (1 - missProbability(45, copies, n - 5)) + redrawProbability * redrawSuccess;
  }
  const targetIdsForKeep = new Set(targetIds(config.target));
  const deckIds = deckFor(config.counts).filter(id => !targetIdsForKeep.has(id));
  const builtinKeepCopies = deckIds.filter(isBuiltinKeepCard).length;
  const customKeepCopies = deckIds.filter(id => config.keepCardIds.includes(id) && !isBuiltinKeepCard(id)).length;
  const fillerCopies = 50 - copies - builtinKeepCopies - customKeepCopies;
  let notKept = 0;
  // Custom keep cards are keep-if-present anchors. Redraws therefore require zero
  // custom cards and fewer than the threshold of built-in searcher/Stage cards.
  for (let keepCards = 0; keepCards < config.keepSearchers; keepCards++) {
    notKept += choose(builtinKeepCopies, keepCards) * choose(fillerCopies, 5 - keepCards);
  }
  const notKeptProbability = notKept / choose(50, 5);
  const noTargetProbability = missProbability(50, copies, 5);
  const keptWithoutTargetProbability = noTargetProbability - notKeptProbability;
  const laterDraws = n - 5;
  const keptHandSuccess = 1 - missProbability(45, copies, laterDraws);
  return hitOpening + keptWithoutTargetProbability * keptHandSuccess + notKeptProbability * redrawSuccess;
}

// Safely wrapped for the API: an invalid deck simply has no reference value.
export function safeExactNatural(config: Config): {exact: number | null; reason?: string} {
  try {
    const exact = exactNatural(config);
    return Number.isFinite(exact) && exact >= 0 && exact <= 1 ? {exact} : {exact: null, reason: 'out_of_range'};
  } catch (error) {
    return {exact: null, reason: error instanceof Error ? error.message : 'invalid_deck'};
  }
}
