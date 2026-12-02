import {type Timestamp} from 'firebase/firestore';
import {getCard, maxCopies} from '../cards';
import {snapshotDeck, deckName, type SavedDeck} from '../savedDecks';
import {strictCloudDeck} from '../deckSnapshot';
import type {KeepCondition} from '../strategies';
import type {Config} from '../engine';
export type CloudDeck = SavedDeck & {revision: number; generation: string; deleted?: boolean};
// Absence of deleted means active for existing v2 records. New writes set it.
export type WireDeck = {schemaVersion: 2; generation: string; name: string; revision: number; updatedAt: unknown; deleted?: boolean; deck: Omit<Config, 'counts' | 'keepGroups'> & {keepGroups: {conditions: string[]}[]; cards: Record<string, number>; unlimitedCards: Record<string, number>}};
export const cloudDeckName = (name: string) => deckName(name.normalize('NFC'));
export const cloudNameKey = (name: string) => cloudDeckName(name).toLowerCase();
export function encodeDeck(name: string, config: Config, revision: number, updatedAt: unknown, generation: string = crypto.randomUUID()): WireDeck {
  const {counts, keepGroups, ...settings} = snapshotDeck(config);
  if (Object.keys(counts).length > 50 || settings.keepCardIds.length > 50) throw new Error('Cloud decks support up to 50 distinct printings and 50 custom keep cards.');
  const cards: Record<string, number> = {}, unlimitedCards: Record<string, number> = {};
  for (const [id, copies] of Object.entries(counts)) (maxCopies(getCard(id)!) > 4 ? unlimitedCards : cards)[id] = copies;
  return {schemaVersion: 2, deleted: false, generation, name: cloudDeckName(name), revision, updatedAt, deck: {...settings, keepGroups: keepGroups!.map(conditions => ({conditions: conditions.map(c => c.kind === 'card' ? `C:${c.cardId}:${c.min}` : `${c.kind === 'stage' ? 'S' : 'H'}:${c.min}`)})), cards, unlimitedCards}};
}
export function decodeDeck(id: string, data: WireDeck): CloudDeck {
  if (!data || data.schemaVersion !== 2 || (data.deleted !== undefined && typeof data.deleted !== 'boolean') || typeof data.name !== 'string' || typeof data.generation !== 'string' || !/^[0-9a-f-]{36}$/.test(data.generation) || !Number.isInteger(data.revision) || data.revision < 1 || data.revision > 2147483647 || deckName(data.name) !== data.name) throw new Error('Invalid cloud deck schema. Reload after checking the repository rules/schema.');
  if (Object.keys(data).some(key => !['schemaVersion','generation','name','revision','updatedAt','deck','deleted'].includes(key)) || !data.deck || typeof data.deck !== 'object' || Array.isArray(data.deck)) throw new Error('Invalid cloud record fields.');
  const required = ['leader','cards','unlimitedCards','target','mode','reserveLeader','keepRule','keepSearchers','keepCardIds','keepGroups','actionPriority','order','endpoint','turn','don','mulligan','phase','runs','seed','randomSeed','extraDraws'];
  if (Object.keys(data.deck).length !== required.length || required.some(key => !Object.hasOwn(data.deck, key))) throw new Error('Invalid or incomplete cloud deck fields.');
  const {cards, unlimitedCards, keepGroups, ...settings} = data.deck;
  if (!Array.isArray(keepGroups) || keepGroups.some(g => !Array.isArray(g?.conditions))) throw new Error('Invalid cloud combination groups.');
  const counts: Record<string, number> = {};
  for (const [map, exception] of [[cards, false], [unlimitedCards, true]] as const) {
    if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('Invalid cloud card map.');
    for (const [cardId, quantity] of Object.entries(map)) {
      const card = getCard(cardId);
      if (!card || card.kind === 'Leader' || (maxCopies(card) > 4) !== exception || Object.hasOwn(counts, cardId) || !Number.isInteger(quantity) || quantity < 1 || quantity > maxCopies(card)) throw new Error('Invalid cloud card quantities.');
      counts[cardId] = quantity;
    }
  }
  if (Object.keys(counts).length > 50) throw new Error('Too many cloud printings.');
  const time = data.updatedAt as Timestamp;
  if (typeof time?.toDate !== 'function') throw new Error('Missing acknowledged cloud timestamp.');
  return {id, deleted: data.deleted === true, generation: data.generation, name: data.name, revision: data.revision, updatedAt: time.toDate().toISOString(), deck: strictCloudDeck({...settings, counts, keepGroups: keepGroups.map(g => g.conditions.map((encoded): KeepCondition => {
    if (typeof encoded !== 'string' || !/^(S:[1-5]|H:[1-5]|C:(?:[A-Z]{2}[0-9]{2}|P)-[0-9]{3}:[1-5])$/.test(encoded)) throw new Error('Invalid cloud condition encoding.');
    const parts = encoded.split(':');
    return {kind: parts[0] === 'S' ? 'stage' : parts[0] === 'H' ? 'searcher' : 'card', cardId: parts[0] === 'C' ? parts[1] : '', min: Number(parts.at(-1))};
  }))})};
}
async function hashName(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
export const cloudNameId = (name: string) => hashName(cloudNameKey(name));
export async function checkedCloudRecord(id: string, data: WireDeck): Promise<CloudDeck> {
  const record = decodeDeck(id, data);
  // Accept historical non-NFC hashes only when they match the stored raw name.
  // Neither arbitrary IDs nor an in-place legacy name rewrite are accepted.
  if (id !== await cloudNameId(record.name) && id !== await hashName(deckName(record.name).toLowerCase())) throw new Error('Cloud record name does not match its document ID. Trusted operator repair required.');
  return record;
}
export async function decodeCloudRecords(documents: {id: string; data: WireDeck}[]) {
  const warnings: string[] = [], records: CloudDeck[] = [];
  for (const document of documents) {
    try {
      const record = await checkedCloudRecord(document.id, document.data);
      if (!record.deleted) records.push(record);
    } catch { warnings.push(`Skipped corrupt cloud record ${document.id}. No data was changed; trusted operator repair required.`); }
  }
  const keys = new Map<string, number>();
  for (const record of records) { const key = cloudNameKey(record.name); keys.set(key, (keys.get(key) ?? 0) + 1); }
  const decks = records.filter(record => {
    if (keys.get(cloudNameKey(record.name))! > 1) {
      warnings.push(`Conflicting canonical name at ${record.id}. Record hidden from editing; trusted operator repair required.`);
      return false;
    }
    if (record.name !== cloudDeckName(record.name)) warnings.push(`Legacy non-NFC name at ${record.id}. Kept readable; Rename explicitly to migrate, never silently rewritten.`);
    return true;
  }).sort((a,b) => a.name.localeCompare(b.name));
  return {decks, warnings};
}
export class CloudConflict extends Error {
  constructor() { super('This cloud deck changed on another device. Reload saved decks, review the latest version, then retry. No stale version was overwritten.'); }
}
export function cloudError(error: unknown): string {
  const code = (error as {code?: string})?.code;
  if (code === 'permission-denied') return 'Cloud permission denied. Confirm this is a verified Google account and publish the repository owner-only Firestore rules. Master does not bypass ownership.';
  if (code === 'not-found' || code === 'failed-precondition') return 'Cloud database not ready. Create the default Firestore database in production mode and deploy the repository rules; then reload.';
  if (code === 'unavailable' || code === 'deadline-exceeded') return 'Cloud is offline or unavailable. Saving was not acknowledged. Reconnect and reload before retrying; do not assume it was saved.';
  if (code === 'aborted') return new CloudConflict().message;
  return error instanceof Error ? error.message : 'Cloud operation failed. Reload before retrying; nothing is marked saved without acknowledgement.';
}
