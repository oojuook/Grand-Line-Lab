// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest';
const sdk = vi.hoisted(() => ({initializeApp: vi.fn(), getApps: vi.fn(() => []), getAuth: vi.fn()}));
vi.mock('firebase/app', () => ({getApps: sdk.getApps, initializeApp: sdk.initializeApp}));
vi.mock('firebase/auth', () => ({getAuth: sdk.getAuth}));
import {getBrowserAuth} from './firebase';
import {SETUP_REQUIRED} from './model';
afterEach(() => {vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks();});
describe('safe browser initialization', () => {
  it('does not initialize Firebase when key is absent', () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', '');
    expect(getBrowserAuth()).toEqual({auth: null, error: SETUP_REQUIRED});
    expect(sdk.initializeApp).not.toHaveBeenCalled(); expect(sdk.getAuth).not.toHaveBeenCalled();
  });
  it('does not initialize outside the browser', () => {
    vi.stubGlobal('window', undefined);
    expect(getBrowserAuth().auth).toBeNull(); expect(sdk.initializeApp).not.toHaveBeenCalled();
  });
});
