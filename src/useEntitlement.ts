import {useCallback, useEffect, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {errorMessage, fetchEntitlement, type Entitlement} from './api';

const inactive: Entitlement = {active: false, plan: null, source: null, expiresAt: null, owner: false, quarantined: false};

// Display only. Every paid API independently authenticates and checks access.
export function useEntitlement(user: User | null, authLoading: boolean) {
  const uid = user?.uid ?? null;
  const identity = useRef({uid, authLoading, generation: 0});
  if (identity.current.uid !== uid || identity.current.authLoading !== authLoading) {
    identity.current = {uid, authLoading, generation: identity.current.generation + 1};
  }
  const generation = identity.current.generation;
  const [snapshot, setSnapshot] = useState({generation, entitlement: inactive, loading: !!user, error: ''});
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const current = () => identity.current.uid === uid && identity.current.generation === generation && !identity.current.authLoading;
    // An externally retained callback from a prior account must be a no-op,
    // even when invoked AFTER the new account's request finished.
    if (!current()) return;
    const version = ++revision.current;
    const valid = () => current() && version === revision.current;
    if (!user) {setSnapshot({generation, entitlement: inactive, loading: false, error: ''}); return;}
    setSnapshot({generation, entitlement: inactive, loading: true, error: ''});
    try {
      const next = await fetchEntitlement(user);
      if (valid()) setSnapshot({generation, entitlement: next, loading: false, error: ''});
    } catch (cause) {
      if (valid()) setSnapshot({generation, entitlement: inactive, loading: false, error: errorMessage(cause)});
    }
  }, [user, uid, generation]);
  useEffect(() => {
    if (!authLoading) void refresh();
    return () => {revision.current++;};
  }, [authLoading, refresh]);
  const visible = snapshot.generation === generation ? snapshot : {entitlement: inactive, loading: !!user, error: ''};
  return {entitlement: visible.entitlement, loading: authLoading || visible.loading, error: visible.error, refresh};
}
