import {after, before, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, serverTimestamp, runTransaction, Timestamp} from 'firebase/firestore';

if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) throw new Error('Rules tests require the localhost emulator. Never run against a live project.');
const projectId = 'demo-grand-line-lab';
let env;
const google = {email_verified: true, firebase: {sign_in_provider: 'google.com'}};
const uid = 'alice', id = 'a'.repeat(64), generation = '11111111-1111-4111-8111-111111111111';
const dbFor = (user = uid, claims = google) => env.authenticatedContext(user, claims).firestore();
const reference = (db, user = uid, key = id) => doc(db, 'users', user, 'decks', key);
const base = () => ({schemaVersion: 2, generation, name: 'Stage and Search', revision: 1, updatedAt: serverTimestamp(), deck: {
  leader: 'OP09-042', cards: {'OP09-060': 2, 'OP09-056': 4}, unlimitedCards: {}, target: 'EB05-021', mode: 'search', reserveLeader: true,
  keepRule: 'combinations', keepSearchers: 2, keepCardIds: [], keepGroups: [{conditions: ['S:1', 'H:1']}],
  actionPriority: ['OP09-060', 'OP09-056', 'OP09-057', 'EB02-031'], order: 'first', endpoint: 'turn', turn: 3, don: 5, mulligan: true, phase: 'main', runs: 10000, seed: 314159, randomSeed: true, extraDraws: 0,
}});
before(async () => {
  env = await initializeTestEnvironment({projectId, firestore: {rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')}});
});
beforeEach(async () => env.clearFirestore());
after(async () => env?.cleanup());
async function seed() {await env.withSecurityRulesDisabled(async context => {await setDoc(reference(context.firestore()), {...base(), updatedAt: Timestamp.now()});});}

test('verified Google owner can create, list, read, revise and tombstone own deck', async () => {
  const db = dbFor(), ref = reference(db);
  await assertSucceeds(setDoc(ref, base()));
  await assertSucceeds(getDoc(ref)); await assertSucceeds(getDocs(collection(db, 'users', uid, 'decks')));
  await assertSucceeds(updateDoc(ref, {revision: 2, updatedAt: serverTimestamp()}));
  await assertSucceeds(updateDoc(ref, {deleted: true, revision: 3, updatedAt: serverTimestamp()}));
  await assertFails(deleteDoc(ref));
});
test('other verified Google users cannot read/list/create/update/delete owner data', async () => {
  await seed(); const db = dbFor('bob'); const ref = reference(db);
  await assertFails(getDoc(ref)); await assertFails(getDocs(collection(db, 'users', uid, 'decks')));
  await assertFails(setDoc(reference(db, uid, 'b'.repeat(64)), base()));
  await assertFails(updateDoc(ref, {revision: 2, updatedAt: serverTimestamp()})); await assertFails(deleteDoc(ref));
});
test('master is not a bypass for another UID', async () => {
  await seed(); const db = dbFor('master', {...google, master: true});
  await assertFails(getDoc(reference(db))); await assertFails(setDoc(reference(db), base())); await assertFails(deleteDoc(reference(db)));
  await assertSucceeds(setDoc(reference(db, 'master'), base()));
});
for (const [name, claims] of [
  ['unverified Google', {...google, email_verified: false}],
  ['non-Google verified', {email_verified: true, firebase: {sign_in_provider: 'password'}}],
  ['Google linked but password session', {email_verified: true, firebase: {sign_in_provider: 'password', identities: {'google.com': ['google-id']}}}],
  ['missing verification', {firebase: {sign_in_provider: 'google.com'}}],
]) test(`${name} is denied reads and all writes even to own UID`, async () => {
  await seed(); const ref = reference(dbFor(uid, claims));
  await assertFails(getDoc(ref)); await assertFails(setDoc(ref, base())); await assertFails(deleteDoc(ref));
});
test('unauthenticated guest and all unrecognized paths are denied', async () => {
  await seed(); const guest = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(reference(guest))); await assertFails(setDoc(reference(guest), base()));
  const db = dbFor(); await assertFails(setDoc(doc(db, 'public', 'deck'), base())); await assertFails(getDocs(collection(db, 'users')));
  await assertFails(setDoc(doc(db, 'users', uid), {master: true}));
});
test('revision must start at one, increment exactly once and keep generation', async () => {
  const ref = reference(dbFor()); await assertFails(setDoc(ref, {...base(), revision: 2}));
  await assertSucceeds(setDoc(ref, base()));
  for (const revision of [1, 3, 0, 1.5]) await assertFails(updateDoc(ref, {revision, updatedAt: serverTimestamp()}));
  await assertFails(updateDoc(ref, {generation: '22222222-2222-4222-8222-222222222222', revision: 2, updatedAt: serverTimestamp()}));
});
test('concurrent transactions only permit one update from an expected revision', async () => {
  const ref = reference(dbFor()); await setDoc(ref, base());
  const write = () => runTransaction(ref.firestore, async transaction => {
    const snap = await transaction.get(ref); if (snap.data().revision !== 1) throw new Error('revision conflict');
    transaction.update(ref, {revision: 2, updatedAt: serverTimestamp()});
  });
  const results = await Promise.allSettled([write(), write()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await getDoc(ref)).data().revision, 2);
});
const invalid = [
  ['unknown top-level field', r => {r.isMaster = true;}],
  ['wrong schema version', r => {r.schemaVersion = 1;}],
  ['oversized name', r => {r.name = 'x'.repeat(81);} ],
  ['empty name', r => {r.name = '';}],
  ['bad generation', r => {r.generation = 'bad';}],
  ['client timestamp', r => {r.updatedAt = Timestamp.fromMillis(1);}],
  ['unknown config field', r => {r.deck.cloudSharing = true;}],
  ['unknown catalog ID', r => {r.deck.cards = {'OP99-999': 1};}],
  ['leader in main deck', r => {r.deck.cards = {'OP09-042': 1};}],
  ['invalid leader', r => {r.deck.leader = 'OP09-060';}],
  ['too many normal copies', r => {r.deck.cards['OP09-060'] = 5;}],
  ['fractional copies', r => {r.deck.cards['OP09-060'] = 1.5;}],
  ['negative copies', r => {r.deck.cards['OP09-060'] = -1;}],
  ['normal ID in unlimited map', r => {r.deck.unlimitedCards = {'OP09-060': 50};}],
  ['legacy array cards', r => {r.deck.cards = [{id: 'OP09-060', quantity: 1}];}],
  ['oversized card map', r => {const catalog = JSON.parse(readFileSync(new URL('../src/data/catalog.json', import.meta.url), 'utf8')); r.deck.cards = Object.fromEntries(catalog.filter(c => c.kind !== 'Leader').slice(0, 51).map(c => [c.id,1]));}],
  ['bad model', r => {r.deck.mode = 'all-effects';}],
  ['bad target', r => {r.deck.target = 'OP99-999';}],
  ['zero condition minimum', r => {r.deck.keepGroups[0].conditions[0] = 'S:0';}],
  ['oversized minimum', r => {r.deck.keepGroups[0].conditions[0] = 'S:6';}],
  ['bad condition enum', r => {r.deck.keepGroups[0].conditions[0] = 'ALL:1';}],
  ['specific unknown card', r => {r.deck.keepGroups[0].conditions[0] = 'C:OP99-999:1';}],
  ['too many groups', r => {r.deck.keepGroups = Array(4).fill(r.deck.keepGroups[0]);}],
  ['empty group', r => {r.deck.keepGroups = [{conditions: []}];}],
  ['more than six predicates', r => {r.deck.keepGroups = Array(3).fill({conditions: Array(3).fill(r.deck.keepGroups[0].conditions[0])});}],
  ['duplicate action', r => {r.deck.actionPriority[0] = 'OP09-056';}],
  ['unknown action', r => {r.deck.actionPriority[0] = 'OP09-048';}],
  ['bad runs', r => {r.deck.runs = 1000001;}],
  ['bad turn', r => {r.deck.turn = 7;}],
  ['bad seed', r => {r.deck.seed = -1;}],
  ['comma injection key', r => {r.deck.cards = {'OP09-060,OP09-056': 1};}],
  ['comma injection keep ID', r => {r.deck.keepCardIds = ['OP09-060,OP09-056'];}],
  ['nonstring keep ID', r => {r.deck.keepCardIds = [1];}],
  ['missing required setting', r => {delete r.deck.seed;}],
  ['legacy object condition', r => {r.deck.keepGroups[0].conditions[0] = {kind: 'stage', cardId: '', min: 1};}],
  ['condition delimiter injection', r => {r.deck.keepGroups[0].conditions[0] = 'S:1,H:1';}],
  ['unlimited negative copies', r => {r.deck.unlimitedCards = {'OP01-075': -1};}],
  ['unlimited over limit', r => {r.deck.unlimitedCards = {'OP01-075': 51};}],
  ['nonboolean mulligan', r => {r.deck.mulligan = 'true';}],
];
for (const [name, mutate] of invalid) test(`schema denies ${name}`, async () => {
  const record = base(); mutate(record); await assertFails(setDoc(reference(dbFor()), record));
});
test('bounded maximum schema and printed unlimited-copy exception accepted', async () => {
  const catalog = JSON.parse(readFileSync(new URL('../src/data/catalog.json', import.meta.url), 'utf8'));
  const record = base(), chosen = catalog.filter(c => c.kind !== 'Leader').slice(0, 50);
  record.deck.cards = Object.fromEntries(chosen.map(c => [c.id, 1]));
  record.deck.keepCardIds = chosen.map(c => c.id);
  record.deck.keepGroups = Array(3).fill({conditions: ['S:1', 'H:1']});
  await assertSucceeds(setDoc(reference(dbFor()), record));
  const exception = catalog.find(c => /any number of this card/i.test(c.effect));
  assert.ok(exception); const unlimited = base(); unlimited.deck.cards = {}; unlimited.deck.unlimitedCards = {[exception.id]: 50};
  await assertSucceeds(setDoc(reference(dbFor(), uid, 'b'.repeat(64)), unlimited));
});

test('hard deletes and stale tombstone writes are rejected by the server', async () => {
  const ref = reference(dbFor()); await setDoc(ref, base());
  await updateDoc(ref, {revision: 2, updatedAt: serverTimestamp()});
  await assertFails(deleteDoc(ref));
  await assertFails(updateDoc(ref, {deleted: true, revision: 2, updatedAt: serverTimestamp()}));
  await assertSucceeds(updateDoc(ref, {deleted: true, revision: 3, updatedAt: serverTimestamp()}));
  assert.equal((await getDoc(ref)).data().deleted, true);
});
test('resurrection increments revision and retains generation/name; stale active writes fail', async () => {
  const ref = reference(dbFor()); await setDoc(ref, base());
  await updateDoc(ref, {deleted: true, revision: 2, updatedAt: serverTimestamp()});
  await assertFails(setDoc(ref, base()));
  await assertFails(updateDoc(ref, {deleted: false, revision: 3, generation: '22222222-2222-4222-8222-222222222222', updatedAt: serverTimestamp()}));
  await assertSucceeds(updateDoc(ref, {deleted: false, revision: 3, updatedAt: serverTimestamp()}));
  await assertFails(updateDoc(ref, {revision: 2, updatedAt: serverTimestamp()}));
  await assertFails(deleteDoc(ref));
});
test('same-document rename denied for active records and tombstones', async () => {
  const ref = reference(dbFor()); await setDoc(ref, base());
  await assertFails(updateDoc(ref, {name: 'Changed', revision: 2, updatedAt: serverTimestamp()}));
  await updateDoc(ref, {deleted: true, revision: 2, updatedAt: serverTimestamp()});
  await assertFails(updateDoc(ref, {name: 'Changed', deleted: false, revision: 3, updatedAt: serverTimestamp()}));
});
test('rename atomically creates destination and tombstones source, never hard-deletes', async () => {
  const db = dbFor(), source = reference(db), destination = reference(db, uid, 'b'.repeat(64));
  await setDoc(source, base());
  await assertSucceeds(runTransaction(db, async transaction => {
    const current = await transaction.get(source);
    transaction.set(destination, {...base(), name: 'Renamed'});
    transaction.update(source, {deleted: true, revision: current.data().revision + 1, updatedAt: serverTimestamp()});
  }));
  assert.equal((await getDoc(source)).data().deleted, true);
  assert.equal((await getDoc(destination)).data().name, 'Renamed');
});
test('deleted flag must be boolean and tombstones cannot be created as revision one', async () => {
  const ref = reference(dbFor());
  await assertFails(setDoc(ref, {...base(), deleted: true}));
  await assertFails(setDoc(ref, {...base(), deleted: 'true'}));
  await assertSucceeds(setDoc(ref, {...base(), deleted: false}));
});
test('rules deliberately cannot validate name hash: clients must quarantine mismatches', async () => {
  await assertSucceeds(setDoc(reference(dbFor()), base()));
  // This fixture ID is not SHA-256(name); it demonstrates the documented boundary,
  // not a claim of server-authoritative name uniqueness. Updates still freeze name.
});

test('server-owned billing namespace is never readable or writable by clients', async () => {
  for (const mode of ['sandbox', 'live']) {
    const db = dbFor();
    // Even the rightful owner of the uid cannot read the entitlement mirror or
    // any server billing document (all writes happen with Admin privileges).
    await assertFails(getDoc(doc(db, 'billing', mode, 'entitlements', uid)));
    await assertFails(setDoc(doc(db, 'billing', mode, 'entitlements', uid), {active: true}));
    await assertFails(setDoc(doc(db, 'billing', mode, 'freeEmailAllowlist', 'a'.repeat(64)), {active: true}));
    await assertFails(setDoc(doc(db, 'billing', mode, 'payments', 'prepaid:cs_test'), {uid}));
    await assertFails(getDoc(doc(db, 'users', uid, 'billing', mode)));
    await assertFails(setDoc(doc(db, 'users', uid, 'billing', mode), {active: true}));
  }
  // The anonymous client gets the same deny.
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'billing', 'sandbox', 'entitlements', uid)));
});
