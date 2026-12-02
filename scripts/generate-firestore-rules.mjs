import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root = new URL('../', import.meta.url);
const catalog = JSON.parse(readFileSync(new URL('src/data/catalog.json', root), 'utf8'));
const list = predicate => JSON.stringify(catalog.filter(predicate).map(c => c.id));
const pattern = predicate => {
  const sets = new Map();
  for (const c of catalog.filter(predicate)) {const [set, number] = c.id.split('-'); const ids = sets.get(set) ?? []; ids.push(number); sets.set(set, ids);}
  const trie = strings => {
    if (strings.includes('')) return '';
    const byFirst = new Map();
    for (const s of strings) {const rest = byFirst.get(s[0]) ?? []; rest.push(s.slice(1)); byFirst.set(s[0], rest);}
    const byTail = new Map();
    for (const [first, rest] of byFirst) {const tail = trie(rest); byTail.set(tail, (byTail.get(tail) ?? '') + first);}
    const parts = [...byTail].map(([tail, chars]) => (chars.length === 1 ? chars : `[${chars}]`) + tail);
    return parts.length === 1 ? parts[0] : '(' + parts.join('|') + ')';
  };
  return '(' + [...sets].map(([set, numbers]) => `${set}-${trie(numbers)}`).join('|') + ')';
};
const replacements = {
  __MAIN_REGEX__: pattern(c => c.kind !== 'Leader'),
  __LEADER_REGEX__: pattern(c => c.kind === 'Leader'),
  __MAIN_IDS__: list(c => c.kind !== 'Leader'),
  __UNLIMITED__: list(c => /any number of this card/i.test(c.effect ?? '')),
  __UNLIMITED_CHECKS__: catalog.filter(c => /any number of this card/i.test(c.effect ?? '')).map(c => `unlimitedAt(unlimited, '${c.id}')`).join(' && '),
};
let output = readFileSync(new URL('scripts/firestore.rules.template', root), 'utf8');
for (const [key, value] of Object.entries(replacements)) output = output.replaceAll(key, value);
output = '// Generated from bundled catalog by npm run rules:generate; do not weaken ownership.\n' + output;
if (process.argv.includes('--check')) {
  if (readFileSync(new URL('firestore.rules', root), 'utf8') !== output) throw new Error('firestore.rules is stale; run npm run rules:generate and review/commit it.');
  console.log('Rules match the bundled catalog/template.');
} else {
  writeFileSync(new URL('firestore.rules', root), output);
  console.log(`Generated ${fileURLToPath(new URL('firestore.rules', root))}; no network or live deployment.`);
}
