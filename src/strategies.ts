import {getCard, targetIds} from './cards';

export const SUPPORTED_SEARCHERS = ['OP09-056', 'OP09-057', 'EB02-031'] as const;
export const DEFAULT_ACTION_PRIORITY = ['OP09-060', ...SUPPORTED_SEARCHERS];
export type KeepCondition = {kind: 'stage' | 'searcher' | 'card'; cardId: string; min: number};
export type KeepGroup = KeepCondition[];
export const DEFAULT_KEEP_GROUPS: KeepGroup[] = [[
  {kind: 'stage', cardId: '', min: 1}, {kind: 'searcher', cardId: '', min: 1},
]];

export function validActionPriority(value: unknown): value is string[] {
  return Array.isArray(value) && value.length === 4 && new Set(value).size === 4
    && value.every(id => typeof id === 'string' && DEFAULT_ACTION_PRIORITY.includes(id));
}
export function actionPriority(value: unknown): string[] {
  return validActionPriority(value) ? [...value] : [...DEFAULT_ACTION_PRIORITY];
}
export function validKeepGroups(value: unknown): value is KeepGroup[] {
  return Array.isArray(value) && value.length >= 1 && value.length <= 3
    && value.every(group => Array.isArray(group) && group.length >= 1 && group.length <= 3
      && group.every(c => c && ['stage', 'searcher', 'card'].includes(c.kind)
        && Number.isInteger(c.min) && c.min >= 1 && c.min <= 5
        && (c.kind === 'card' ? typeof c.cardId === 'string' && !!getCard(c.cardId) && getCard(c.cardId)?.kind !== 'Leader' : c.cardId === '')
        && Object.keys(c).every(key => ['kind', 'cardId', 'min'].includes(key))))
    && value.reduce((n, group) => n + group.length, 0) <= 6;
}
export function keepGroups(value: unknown): KeepGroup[] {
  return structuredClone(validKeepGroups(value) ? value : DEFAULT_KEEP_GROUPS);
}
export function conditionMatches(c: KeepCondition, id: string): boolean {
  if (c.kind === 'stage') return getCard(id)?.kind === 'Stage';
  if (c.kind === 'searcher') return SUPPORTED_SEARCHERS.includes(id as typeof SUPPORTED_SEARCHERS[number]);
  return c.cardId === id;
}
export function conditionLabel(c: KeepCondition): string {
  return c.kind === 'stage' ? 'any catalog Stage' : c.kind === 'searcher' ? 'supported searcher (OP09-056 / OP09-057 / EB02-031)' : `${getCard(c.cardId)?.name ?? c.cardId} (${c.cardId})`;
}
export function combinationReview(groups: KeepGroup[], hand: string[]) {
  const reviews = groups.map(group => group.map(condition => ({condition, count: hand.filter(id => conditionMatches(condition, id)).length})));
  const matched = reviews.some(group => group.every(({condition, count}) => count >= condition.min));
  const detail = reviews.map((group, i) => `Group ${i + 1}: ${group.map(({condition, count}) => `${conditionLabel(condition)} ${count}/${condition.min} ${count >= condition.min ? 'match' : 'FAIL'}`).join(' AND ')} → ${group.every(({condition, count}) => count >= condition.min) ? 'MATCH' : 'FAIL'}`).join('; ');
  return {matched, detail};
}
function choose(n: number, k: number) {
  if (k < 0 || k > n) return 0;
  let result = 1; for (let i = 1; i <= k; i++) result *= (n - k + i) / i;
  return result;
}
// Number of target-absent opening fives that fail all OR groups. A physical card
// belongs to exactly ONE disjoint predicate signature bucket, so overlaps and
// duplicate requirements do not double-count cards or probability mass.
export function combinationRedrawProbability(counts: Record<string, number>, target: string, groups: KeepGroup[]): number {
  const conditions = groups.flat(), targets = new Set(targetIds(target));
  const buckets = new Map<string, {bits: boolean[]; copies: number}>();
  for (const [id, copies] of Object.entries(counts)) {
    if (!copies || targets.has(id)) continue;
    const bits = conditions.map(c => conditionMatches(c, id)), signature = bits.map(Number).join('');
    const bucket = buckets.get(signature);
    if (bucket) bucket.copies += copies; else buckets.set(signature, {bits, copies});
  }
  const list = [...buckets.values()], totals = conditions.map(() => 0); let failedWeight = 0;
  const enumerate = (index: number, remaining: number, weight: number) => {
    if (index === list.length) {
      if (remaining) return;
      let offset = 0;
      const match = groups.some(group => {const start = offset; offset += group.length; return group.every((c, i) => totals[start + i] >= c.min);});
      if (!match) failedWeight += weight;
      return;
    }
    const bucket = list[index];
    for (let n = 0; n <= Math.min(remaining, bucket.copies); n++) {
      bucket.bits.forEach((bit, i) => {if (bit) totals[i] += n;});
      enumerate(index + 1, remaining - n, weight * choose(bucket.copies, n));
      bucket.bits.forEach((bit, i) => {if (bit) totals[i] -= n;});
    }
  };
  enumerate(0, 5, 1);
  return failedWeight / choose(50, 5);
}
