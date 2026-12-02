import {useEffect, useRef, useState} from 'react';
import {accountRepository, type DeckRepository} from './repository';
import {cloudError, type CloudDeck} from './model';

export type CloudStatus = 'loading' | 'saving' | 'saved' | 'error' | 'not-enabled' | 'permission';
type CloudState = {uid: string; decks: CloudDeck[]; warnings: string[]; status: CloudStatus; error: string};
export function useCloudDecks(uid: string, verifiedGoogle: boolean) {
  const enabled = import.meta.env.VITE_FIRESTORE_ENABLED === 'true';
  const [reload, setReload] = useState(0);
  const empty = {uid, decks: [], warnings: [], status: 'loading' as const, error: ''};
  const [state, setState] = useState<CloudState>(empty);
  const scope = useRef<{uid: string; repository: DeckRepository; active: boolean; pending: boolean; writeError: boolean} | null>(null);
  const visible = state.uid === uid ? state : empty;
  useEffect(() => {
    const old = scope.current; if (old) old.active = false;
    scope.current = null;
    if (!enabled || !verifiedGoogle) {
      setState({uid, decks: [], warnings: [], status: !enabled ? 'not-enabled' : 'permission', error: !enabled ? 'Account cloud saving is not enabled in this build. Set VITE_FIRESTORE_ENABLED=true only after creating Firestore and deploying the private rules.' : 'Cloud decks require a verified Google session. The working draft is local-only, not saved to the cloud.'});
      return;
    }
    setState(previous => ({uid, decks: previous.uid === uid ? previous.decks : [], warnings: previous.uid === uid ? previous.warnings : [], status: 'loading', error: ''}));
    let unsubscribe: (() => void) | undefined;
    try {
      const current = {uid, repository: accountRepository(uid), active: true, pending: false, writeError: false};
      scope.current = current;
      unsubscribe = current.repository.subscribe((decks, warnings = []) => {
        if (!current.active) return;
        setState(previous => ({uid, decks, warnings, status: current.pending ? 'saving' : current.writeError ? previous.status : 'saved', error: current.writeError ? previous.error : ''}));
      }, cause => {
        if (!current.active) return;
        const denied = (cause as {code?: string}).code === 'permission-denied';
        // Transport errors retain last acknowledged same-UID data for loading/export.
        // Permission loss is real and clears all cloud records from the UI.
        setState(previous => ({...previous, uid, decks: denied ? [] : previous.decks, warnings: denied ? [] : previous.warnings, status: denied ? 'permission' : 'error', error: cloudError(cause)}));
      }, () => {
        if (!current.active) return;
        setState(previous => ({...previous, status: current.pending ? 'saving' : current.writeError ? previous.status : 'loading'}));
      });
      return () => {current.active = false; scope.current = null; unsubscribe?.(); current.repository.dispose();};
    } catch (cause) {setState(previous => ({...previous, uid, status: 'error', error: cloudError(cause)}));}
    return () => {if (scope.current) {scope.current.active = false; scope.current.repository.dispose();} scope.current = null; unsubscribe?.();};
  }, [uid, enabled, verifiedGoogle, reload]);
  const run = async <T,>(operation: (repository: DeckRepository) => Promise<T>): Promise<T | undefined> => {
    const current = scope.current;
    if (!current || !current.active || current.uid !== uid || current.pending) return undefined;
    current.pending = true; current.writeError = false;
    setState(previous => ({...previous, status: 'saving', error: ''}));
    try {
      const result = await operation(current.repository);
      // Best-effort cancellation: SDK commit may have succeeded for old UID,
      // but no old-scope completion is ever shown as success in a new account.
      if (!current.active || scope.current !== current) return undefined;
      setState(previous => ({...previous, status: 'saved', error: ''}));
      return result;
    } catch (cause) {
      if (current.active && scope.current === current) {
        current.writeError = true;
        const denied = (cause as {code?: string}).code === 'permission-denied';
        setState(previous => ({...previous, decks: denied ? [] : previous.decks, warnings: denied ? [] : previous.warnings, status: denied ? 'permission' : 'error', error: cloudError(cause)}));
      }
      return undefined;
    } finally {current.pending = false;}
  };
  return {...visible, run, refresh: () => setReload(n => n + 1), enabled};
}
