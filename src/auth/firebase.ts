import {getApps, initializeApp} from 'firebase/app';
import {getAuth, type Auth} from 'firebase/auth';
import {authErrorMessage, SETUP_REQUIRED} from './model';

export type AuthSetup = {auth: Auth; error: ''} | {auth: null; error: string};

// Never initialize on import or outside the browser. No analytics or data SDK.
export function getBrowserAuth(): AuthSetup {
  if (typeof window === 'undefined') return {auth: null, error: SETUP_REQUIRED};
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
  if (!apiKey) return {auth: null, error: SETUP_REQUIRED};
  try {
    const app = getApps().find(app => app.name === 'grand-line-lab-auth') ?? initializeApp({
      apiKey,
      authDomain: 'grand-line-lab.firebaseapp.com',
      projectId: 'grand-line-lab',
      storageBucket: 'grand-line-lab.firebasestorage.app',
      messagingSenderId: '1081869561267',
      appId: '1:1081869561267:web:4d85bea39dda2dc5b3afc6',
    }, 'grand-line-lab-auth');
    return {auth: getAuth(app), error: ''};
  } catch (error) {
    return {auth: null, error: authErrorMessage(error)};
  }
}
