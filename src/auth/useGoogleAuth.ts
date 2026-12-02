import {useEffect, useRef, useState} from 'react';
import {GoogleAuthProvider, onAuthStateChanged, onIdTokenChanged, signInWithPopup, signOut, type Auth, type User} from 'firebase/auth';
import {getBrowserAuth} from './firebase';
import {authErrorMessage, isMaster} from './model';

export function useGoogleAuth() {
  const [auth, setAuth] = useState<Auth | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [master, setMaster] = useState(false);
  const [verifiedGoogle, setVerifiedGoogle] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [setupError, setSetupError] = useState('');
  const mounted = useRef(false);
  const actionPending = useRef(false);
  const readClaims = useRef<(user: User | null, force?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    mounted.current = true;
    const setup = getBrowserAuth();
    setAuth(setup.auth);
    setSetupError(setup.error);
    if (!setup.auth) {
      setLoading(false);
      return () => { mounted.current = false; };
    }
    let active = true;
    let revision = 0;
    let identity: User | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    // A transport/token-read error is not an authorization fact. Retain only the
    // last successfully checked identity; a new UID starts unverified.
    const fail = (cause: unknown) => {
      if (active) { setLoading(false); setError(authErrorMessage(cause)); }
    };
    const updateClaims = async (next: User | null, force = false, attempt = 0) => {
      clearTimeout(retry);
      const version = ++revision;
      const changed = identity?.uid !== next?.uid;
      identity = next;
      setUser(next);
      if (!next || changed) { setMaster(false); setVerifiedGoogle(false); }
      if (!next) { setLoading(false); setError(''); return; }
      try {
        const token = await next.getIdTokenResult(force);
        if (active && version === revision) {
          setMaster(isMaster(next, token.claims));
          setVerifiedGoogle(isMaster(next, {...token.claims, master: true}));
          setLoading(false);
          setError('');
        }
      } catch (cause) {
        if (active && version === revision) {
          fail(cause);
          if (attempt < 2) retry = setTimeout(() => {
            if (active && version === revision) void updateClaims(next, true, attempt + 1);
          }, attempt === 0 ? 1000 : 3000);
        }
      }
    };
    readClaims.current = updateClaims;
    const offAuth = onAuthStateChanged(setup.auth, next => {
      if (!active) return;
      // Identity changes clear any previous role immediately, before token lookup.
      if (!next || next.uid !== identity?.uid) void updateClaims(next);
    }, fail);
    const offToken = onIdTokenChanged(setup.auth, next => {
      if (active) void updateClaims(next);
    }, fail);
    return () => {
      active = false;
      clearTimeout(retry);
      mounted.current = false;
      ++revision;
      readClaims.current = async () => {};
      offAuth();
      offToken();
    };
  }, []);

  const perform = async (action: () => Promise<unknown>) => {
    if (!auth || actionPending.current) return;
    actionPending.current = true;
    setBusy(true);
    setError('');
    try { await action(); }
    catch (cause) { if (mounted.current) setError(authErrorMessage(cause)); }
    finally {
      actionPending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return {
    user, master, verifiedGoogle, loading, busy, error, setupError,
    signIn: () => perform(() => {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({prompt: 'select_account'});
      return signInWithPopup(auth!, provider);
    }),
    signOut: () => perform(() => signOut(auth!)),
    refreshRole: () => perform(() => readClaims.current(auth!.currentUser, true)),
  };
}
