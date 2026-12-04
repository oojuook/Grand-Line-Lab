// @vitest-environment jsdom
import {act, cleanup, renderHook, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {User} from 'firebase/auth';
import {fetchEntitlement, type Entitlement} from './api';
import {useEntitlement} from './useEntitlement';
vi.mock('./api', () => ({fetchEntitlement: vi.fn(), errorMessage: (e: Error) => e.message}));
afterEach(cleanup); beforeEach(() => {vi.mocked(fetchEntitlement).mockReset();});
const user = (uid: string) => ({uid} as User);
const view = (plan: string): Entitlement => ({active: true, plan, source: 'stripe', expiresAt: null, owner: false, quarantined: false});
function deferred<T>() {let resolve!: (v: T) => void; let reject!: (e: Error) => void; const promise = new Promise<T>((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject};}
it('retained old refresh invoked after new UID is a no-op, not newest authority', async () => {
  const old = deferred<Entitlement>(), fresh = deferred<Entitlement>();
  vi.mocked(fetchEntitlement).mockImplementation(u => u.uid === 'a' ? old.promise : fresh.promise);
  const hook = renderHook(({u}) => useEntitlement(u, false), {initialProps: {u: user('a')}});
  const oldRefresh = hook.result.current.refresh;
  hook.rerender({u: user('b')});
  await act(async () => fresh.resolve(view('yearly')));
  await waitFor(() => expect(hook.result.current.entitlement.plan).toBe('yearly'));
  await act(async () => {await oldRefresh(); old.resolve(view('monthly'));});
  expect(fetchEntitlement).toHaveBeenCalledTimes(2);
  expect(hook.result.current.entitlement.plan).toBe('yearly'); expect(hook.result.current.loading).toBe(false); expect(hook.result.current.error).toBe('');
});
it('old rejection and return to same UID cannot change the new generation', async () => {
  const old = deferred<Entitlement>(); vi.mocked(fetchEntitlement).mockReturnValueOnce(old.promise).mockResolvedValue(view('yearly'));
  const hook = renderHook(({u}) => useEntitlement(u, false), {initialProps: {u: user('a')}});
  const callback = hook.result.current.refresh;
  hook.rerender({u: user('b')}); await waitFor(() => expect(hook.result.current.entitlement.plan).toBe('yearly'));
  hook.rerender({u: user('a')}); await waitFor(() => expect(hook.result.current.entitlement.plan).toBe('yearly'));
  await act(async () => {await callback(); old.reject(new Error('old account failed'));});
  expect(fetchEntitlement).toHaveBeenCalledTimes(3); expect(hook.result.current.error).toBe(''); expect(hook.result.current.entitlement.active).toBe(true);
});
