import {useEffect, useState} from 'react';
import {readDraft, STORAGE_KEY} from './deck';
import {defaultConfig, type Config} from './engine';
import {snapshotDeck} from './savedDecks';

export const accountDraftKey = (uid: string) => `grand-line-lab-account-draft-v1:${encodeURIComponent(uid)}`;
// SessionLab is keyed by UID, so a mounted draft never changes storage scope.
export function useWorkingDraft(uid?: string) {
  const key = uid ? accountDraftKey(uid) : STORAGE_KEY;
  const [initial] = useState(() => {
    if (!uid) return {config: readDraft(), warning: ''};
    try {
      const raw = localStorage.getItem(key);
      return {config: raw ? snapshotDeck(JSON.parse(raw)) : structuredClone(defaultConfig), warning: ''};
    } catch {
      return {config: structuredClone(defaultConfig), warning: 'Account draft could not be read. Export a backup; previous local data has not been overwritten.'};
    }
  });
  const [config, setConfig] = useState<Config>(initial.config);
  const [saveWarning, setSaveWarning] = useState(initial.warning);
  useEffect(() => {
    // Do not overwrite an unreadable existing draft until the user edits/loads.
    if (initial.warning && config === initial.config) return;
    try { localStorage.setItem(key, JSON.stringify(snapshotDeck(config))); setSaveWarning(''); }
    catch { setSaveWarning('Draft NOT saved locally: browser storage is unavailable. Export your deck to keep a copy.'); }
  }, [config, key, initial]);
  return {config, setConfig, saveWarning};
}
