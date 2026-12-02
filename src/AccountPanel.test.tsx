// @vitest-environment jsdom
import React from 'react';
import {act, cleanup, fireEvent, render, renderHook, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {User} from 'firebase/auth';

const sdk = vi.hoisted(() => ({
  setup: vi.fn(), popup: vi.fn(), logout: vi.fn(), offAuth: vi.fn(), offToken: vi.fn(),
  authChanged: null as null | ((user: User | null) => void),
  tokenChanged: null as null | ((user: User | null) => void),
  currentUser: null as User | null,
}));
vi.mock('./auth/firebase', () => ({getBrowserAuth: sdk.setup}));
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {setCustomParameters() {}},
  onAuthStateChanged: vi.fn((_auth, callback) => {sdk.authChanged = callback; return sdk.offAuth;}),
  onIdTokenChanged: vi.fn((_auth, callback) => {sdk.tokenChanged = callback; return sdk.offToken;}),
  signInWithPopup: sdk.popup,
  signOut: sdk.logout,
}));
import {AccountPanel} from './components/AccountPanel';
import {SETUP_REQUIRED} from './auth/model';

const tokenClaims = {master: true, email_verified: true, firebase: {sign_in_provider: 'google.com'}};
function google(claims: Record<string, unknown> = tokenClaims) {
  return {uid: 'uid', displayName: 'Test account', email: 'member@example.test', emailVerified: true,
    providerData: [{providerId: 'google.com'}], getIdTokenResult: vi.fn().mockResolvedValue({claims})} as unknown as User;
}
async function emit(user: User | null) {
  sdk.currentUser = user;
  await act(async () => {sdk.authChanged?.(user); sdk.tokenChanged?.(user);});
}
beforeEach(() => {
  vi.clearAllMocks();
  sdk.currentUser = null;
  sdk.setup.mockReturnValue({auth: {get currentUser() {return sdk.currentUser;}}, error: ''});
  sdk.popup.mockResolvedValue({});
  sdk.logout.mockImplementation(async () => {sdk.currentUser = null; sdk.authChanged?.(null); sdk.tokenChanged?.(null);});
  localStorage.setItem('grand-line-lab-saved-decks-v1', 'local deck sentinel');
});
afterEach(cleanup);

describe('Google account panel with mocked Firebase SDK', () => {
  it('disables login safely when build key is absent', () => {
    sdk.setup.mockReturnValue({auth: null, error: SETUP_REQUIRED});
    render(<AccountPanel/>);
    expect((screen.getByRole('button', {name: 'Sign in with Google'}) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(SETUP_REQUIRED)).toBeTruthy();
    expect(sdk.popup).not.toHaveBeenCalled();
  });
  it('shows loading then optional guest login and opens Google popup', async () => {
    render(<AccountPanel/>);
    expect(screen.getByText('Checking account…')).toBeTruthy();
    await emit(null);
    fireEvent.click(screen.getByRole('button', {name: 'Sign in with Google'}));
    await waitFor(() => expect(sdk.popup).toHaveBeenCalledTimes(1));
    expect(screen.getByText(/sign-in never uploads guest lists/)).toBeTruthy();
  });
  it('shows busy state and prevents duplicate login requests', async () => {
    let resolve!: () => void;
    sdk.popup.mockReturnValue(new Promise<void>(done => {resolve = done;}));
    render(<AccountPanel/>); await emit(null);
    fireEvent.click(screen.getByRole('button', {name: 'Sign in with Google'}));
    const button = screen.getByRole('button', {name: 'Signing in…'}) as HTMLButtonElement;
    expect(button.disabled).toBe(true); fireEvent.click(button);
    expect(sdk.popup).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
  });
  it.each([
    ['auth/popup-blocked', 'Allow popups'],
    ['auth/unauthorized-domain', 'Authorized domains'],
    ['auth/operation-not-allowed', 'Enable Google'],
    ['auth/popup-closed-by-user', 'cancelled'],
  ])('shows useful %s errors', async (code, text) => {
    sdk.popup.mockRejectedValue({code});
    render(<AccountPanel/>); await emit(null);
    fireEvent.click(screen.getByRole('button', {name: 'Sign in with Google'}));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(text));
  });
  it('shows member without claim and responds to token promotion/revocation', async () => {
    render(<AccountPanel/>); await emit(google({}));
    expect(screen.getByText('Member')).toBeTruthy();
    await emit(google()); expect(screen.getByText('Master')).toBeTruthy();
    await emit(google({...tokenClaims, master: false}));
    expect(screen.queryByText('Master')).toBeNull(); expect(screen.getByText('Member')).toBeTruthy();
  });
  it('rejects an unverified or non-Google session despite a master claim', async () => {
    render(<AccountPanel/>);
    await emit({...google(), emailVerified: false}); expect(screen.queryByText('Master')).toBeNull();
    await emit({...google(), providerData: [{providerId: 'password'}] as User['providerData']});
    expect(screen.queryByText('Master')).toBeNull();
  });
  it('refreshes token explicitly after trusted provisioning', async () => {
    const user = google(); render(<AccountPanel/>); await emit(user);
    fireEvent.click(screen.getByRole('button', {name: 'Refresh role'}));
    await waitFor(() => expect(user.getIdTokenResult).toHaveBeenCalledWith(true));
  });
  it('signs out, clears role and leaves local decks untouched', async () => {
    render(<AccountPanel/>); await emit(google());
    fireEvent.click(screen.getByRole('button', {name: 'Sign out'}));
    await screen.findByText('Guest · Google login is optional');
    expect(screen.queryByText('Master')).toBeNull();
    expect(localStorage.getItem('grand-line-lab-saved-decks-v1')).toBe('local deck sentinel');
  });
  it('fails closed on token errors', async () => {
    const user = google(); vi.mocked(user.getIdTokenResult).mockRejectedValue({code: 'auth/network-request-failed'});
    render(<AccountPanel/>); await emit(user);
    expect(screen.queryByText('Master')).toBeNull(); expect(screen.getByRole('alert')).toBeTruthy();
  });
  it('cleans up both subscriptions and ignores late token resolutions after unmount', async () => {
    let resolve!: (value: unknown) => void;
    const user = google(); vi.mocked(user.getIdTokenResult).mockReturnValue(new Promise<unknown>(done => {resolve = done;}) as ReturnType<User['getIdTokenResult']>);
    const view = render(<AccountPanel/>);
    act(() => {sdk.tokenChanged?.(user);}); view.unmount();
    expect(sdk.offAuth).toHaveBeenCalledTimes(1); expect(sdk.offToken).toHaveBeenCalledTimes(1);
    await act(async () => resolve({claims: tokenClaims}));
  });
  it('does not restore an old master claim after signout races a token read', async () => {
    let resolve!: (value: unknown) => void;
    const user = google(); vi.mocked(user.getIdTokenResult).mockReturnValue(new Promise<unknown>(done => {resolve = done;}) as ReturnType<User['getIdTokenResult']>);
    render(<AccountPanel/>); act(() => {sdk.tokenChanged?.(user);}); await emit(null);
    await act(async () => resolve({claims: tokenClaims}));
    expect(screen.queryByText('Master')).toBeNull(); expect(screen.getByText('Guest · Google login is optional')).toBeTruthy();
  });
});

import {useGoogleAuth} from './auth/useGoogleAuth';
it('same-UID token transport failure retains verified state and role, then explicit claims revoke',async()=>{
  const user=google(),{result}=renderHook(()=>useGoogleAuth());await emit(user);
  expect(result.current.verifiedGoogle).toBe(true);expect(result.current.master).toBe(true);
  vi.mocked(user.getIdTokenResult).mockRejectedValue({code:'auth/network-request-failed'});await emit(user);
  expect(result.current.verifiedGoogle).toBe(true);expect(result.current.master).toBe(true);expect(result.current.error).not.toBe('');
  vi.mocked(user.getIdTokenResult).mockResolvedValue({claims:{...tokenClaims,email_verified:false}} as any);await emit(user);
  expect(result.current.verifiedGoogle).toBe(false);expect(result.current.master).toBe(false);
});
it('new UID token error never inherits previous account verification',async()=>{
  const {result}=renderHook(()=>useGoogleAuth());await emit(google());
  const next={...google(),uid:'different'};vi.mocked(next.getIdTokenResult).mockRejectedValue({code:'auth/network-request-failed'});await emit(next);
  expect(result.current.user?.uid).toBe('different');expect(result.current.verifiedGoogle).toBe(false);expect(result.current.master).toBe(false);
});
it('token failures get only two automatic retries; manual refresh remains available',async()=>{
  vi.useFakeTimers();
  try {
    const user=google(),view=renderHook(()=>useGoogleAuth());await emit(user);vi.mocked(user.getIdTokenResult).mockClear().mockRejectedValue({code:'auth/network-request-failed'});
    await act(async()=>{sdk.tokenChanged?.(user);});
    await act(async()=>{await vi.advanceTimersByTimeAsync(1000);});
    await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});
    await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
    expect(user.getIdTokenResult).toHaveBeenCalledTimes(3);expect(view.result.current.verifiedGoogle).toBe(true);
    view.unmount();expect(vi.getTimerCount()).toBe(0);
  } finally {vi.useRealTimers();}
});
it('signout cancels token retry and clears retained verification',async()=>{
  vi.useFakeTimers();
  try {
    const user=google(),{result}=renderHook(()=>useGoogleAuth());await emit(user);vi.mocked(user.getIdTokenResult).mockClear().mockRejectedValue({code:'auth/network-request-failed'});
    await act(async()=>{sdk.tokenChanged?.(user);});await emit(null);
    await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});expect(user.getIdTokenResult).toHaveBeenCalledTimes(1);expect(result.current.verifiedGoogle).toBe(false);
  } finally {vi.useRealTimers();}
});

import {useCloudDecks} from './cloud/useCloudDecks';
const cloudSdk=vi.hoisted(()=>({dispose:vi.fn(),subscribe:vi.fn(),next:null as null|((decks:any[])=>void)}));
vi.mock('./cloud/repository',()=>({accountRepository:()=>({dispose:cloudSdk.dispose,subscribe:cloudSdk.subscribe})}));
it('same-UID token network error does not dispose repository or erase acknowledged lists',async()=>{
  vi.stubEnv('VITE_FIRESTORE_ENABLED','true');
  cloudSdk.subscribe.mockImplementation(next=>{cloudSdk.next=next;return vi.fn();});
  const view=renderHook(()=>{const auth=useGoogleAuth();return {auth,cloud:useCloudDecks(auth.user?.uid??'',auth.verifiedGoogle)};});
  try {
    const user=google();await emit(user);expect(cloudSdk.subscribe).toHaveBeenCalledTimes(1);
    act(()=>cloudSdk.next?.([{id:'deck',name:'Keep',deck:{},revision:1,generation:'g',updatedAt:new Date(0).toISOString()}]));
    vi.mocked(user.getIdTokenResult).mockRejectedValue({code:'auth/network-request-failed'});await emit(user);
    expect(view.result.current.auth.verifiedGoogle).toBe(true);expect(view.result.current.cloud.decks[0].name).toBe('Keep');expect(view.result.current.cloud.status).toBe('saved');expect(cloudSdk.dispose).not.toHaveBeenCalled();
  } finally {view.unmount();vi.unstubAllEnvs();}
});
