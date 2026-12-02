import {collection, doc, getDocsFromServer, disableNetwork, initializeFirestore, memoryLocalCache, onSnapshot, runTransaction, serverTimestamp, terminate, type Firestore} from 'firebase/firestore';
import {initializeApp, deleteApp} from 'firebase/app';
import {initializeAuth, inMemoryPersistence, updateCurrentUser, onIdTokenChanged} from 'firebase/auth';
import {getBrowserAuth} from '../auth/firebase';
import type {Config} from '../engine';
import {CloudConflict, cloudNameId, cloudNameKey, checkedCloudRecord, decodeCloudRecords, encodeDeck, type CloudDeck, type WireDeck} from './model';

export interface DeckRepository {
  dispose: () => void;
  subscribe: (next: (decks: CloudDeck[], warnings?: string[]) => void, error: (error: unknown) => void, pending: () => void) => () => void;
  create: (name: string, deck: Config) => Promise<string>;
  update: (expected: CloudDeck, deck: Config) => Promise<void>;
  rename: (expected: CloudDeck, name: string) => Promise<string>;
  remove: (expected: CloudDeck) => Promise<void>;
}
export function accountRepository(uid: string): DeckRepository {
  const setup = getBrowserAuth();
  if (!setup.auth) throw new Error('Google login must be configured first.');
  const auth = setup.auth;
  const app = initializeApp(auth.app.options, `grand-line-lab-decks-${crypto.randomUUID()}`);
  const scopedAuth = initializeAuth(app, {persistence: inMemoryPersistence});
  const db: Firestore = initializeFirestore(app, {localCache: memoryLocalCache()});
  let closed = false;
  const check = () => {if (closed || auth.currentUser?.uid !== uid) throw new Error('Account changed; old account result ignored. Cancellation is best-effort; an already committed write cannot be retracted.');};
  const ready = updateCurrentUser(scopedAuth, auth.currentUser);
  const stopTokens = onIdTokenChanged(auth, user => {
    if (closed) return;
    if (user?.uid !== uid) {closed = true; void disableNetwork(db).catch(() => {}); void updateCurrentUser(scopedAuth, null).catch(() => {});}
    else void updateCurrentUser(scopedAuth, user).catch(() => {});
  });
  const root = collection(db, 'users', uid, 'decks');
  const ref = (id: string) => doc(root, id);
  const expectRevision = (data: {exists(): boolean; data(): unknown}, expected: CloudDeck) => {
    const wire = data.data() as WireDeck | undefined;
    if (!data.exists() || !wire || wire.deleted === true || wire.revision !== expected.revision || wire.generation !== expected.generation || wire.name !== expected.name) throw new CloudConflict();
  };
  const tombstone = (wire: WireDeck) => ({...wire, deleted: true, revision: wire.revision + 1, updatedAt: serverTimestamp()});
  // Ordinary normalized names share a transactional ID. This preflight additionally
  // refuses known legacy/mismatched name collisions; rules cannot verify SHA-256.
  // It is not a server-authoritative cross-document uniqueness constraint.
  const checkOtherNames = async (name: string, destinationId: string, sourceId?: string) => {
    const snapshot = await getDocsFromServer(root); check();
    for (const document of snapshot.docs) {
      if (document.id === destinationId || document.id === sourceId) continue;
      const wire = document.data() as WireDeck;
      let key: string | undefined;
      try { if (typeof wire.name === 'string') key = cloudNameKey(wire.name); } catch { /* An unrelated corrupt name must not lock healthy records. */ }
      if (key === cloudNameKey(name) && wire.deleted !== true) throw new Error('Conflicting or legacy deck name already exists. Rename the existing record or ask a trusted operator to repair it.');
    }
  };
  const destinationRecord = async (id: string, snapshot: {exists(): boolean; data(): unknown}, name: string, deck: Config) => {
    if (!snapshot.exists()) return encodeDeck(name, deck, 1, serverTimestamp());
    const wire = snapshot.data() as WireDeck;
    const current = await checkedCloudRecord(id, wire); check();
    if (!current.deleted) throw new Error('That deck name already exists. Choose another name or update the selected deck.');
    // Resurrection increments the tombstone version, preserving generation/name.
    // Neither the revision nor the identity is reset (prevents ABA stale writes).
    return {...encodeDeck(current.name, deck, current.revision + 1, serverTimestamp(), current.generation), name: current.name};
  };
  return {
    dispose() {
      closed = true; stopTokens();
      // Stop new network work promptly; neither this nor terminate retracts an
      // already committed request. Hook guards discard every old-scope result.
      void disableNetwork(db).catch(() => {});
      void ready.catch(() => {}).then(() => terminate(db)).catch(() => {}).then(() => deleteApp(app)).catch(() => {});
    },
    subscribe(next, error, pending) {
      check(); let active = true, sequence = 0; let stop: (() => void) | undefined;
      void ready.then(() => {
        if (!active) return; check();
        stop = onSnapshot(root, {includeMetadataChanges: true}, snapshot => {
          const version = ++sequence;
          if (!active || closed || auth.currentUser?.uid !== uid) return;
          if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) {pending(); return;}
          void decodeCloudRecords(snapshot.docs.map(document => ({id: document.id, data: document.data() as WireDeck}))).then(result => {
            if (active && !closed && version === sequence && auth.currentUser?.uid === uid) next(result.decks, result.warnings);
          }).catch(cause => {if (active && !closed && version === sequence) error(cause);});
        }, cause => {++sequence; if (active && !closed) error(cause);});
      }).catch(cause => {if (active && !closed) error(cause);});
      return () => {active = false; ++sequence; stop?.();};
    },
    async create(name, deck) {
      check(); await ready; check(); const id = await cloudNameId(name); check(); await checkOtherNames(name, id);
      await runTransaction(db, async transaction => {
        check(); const current = await transaction.get(ref(id)); check();
        const record = await destinationRecord(id, current, name, deck); check();
        transaction.set(ref(id), record);
      }); check(); return id;
    },
    async update(expected, deck) {
      check(); await ready; check(); await runTransaction(db, async transaction => {
        check(); const current = await transaction.get(ref(expected.id)); check(); expectRevision(current, expected);
        const fresh = await checkedCloudRecord(expected.id, current.data() as WireDeck); check();
        transaction.set(ref(expected.id), {...encodeDeck(fresh.name, deck, fresh.revision + 1, serverTimestamp(), fresh.generation), name: fresh.name});
      }); check();
    },
    async rename(expected, name) {
      check(); await ready; check(); const id = await cloudNameId(name); check();
      if (id === expected.id) throw new Error('Name is unchanged. Use Update saved deck to save draft changes.');
      await checkOtherNames(name, id, expected.id);
      await runTransaction(db, async transaction => {
        check(); const source = await transaction.get(ref(expected.id));
        const destination = await transaction.get(ref(id)); check(); expectRevision(source, expected);
        const wire = source.data() as WireDeck;
        const fresh = await checkedCloudRecord(expected.id, wire); check();
        const record = await destinationRecord(id, destination, name, fresh.deck); check();
        transaction.set(ref(id), record);
        transaction.set(ref(expected.id), tombstone(wire));
      }); check(); return id;
    },
    async remove(expected) {
      check(); await ready; check(); await runTransaction(db, async transaction => {
        check(); const current = await transaction.get(ref(expected.id)); check(); expectRevision(current, expected);
        await checkedCloudRecord(expected.id, current.data() as WireDeck); check();
        transaction.set(ref(expected.id), tombstone(current.data() as WireDeck));
      }); check();
    },
  };
}
