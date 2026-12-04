import {cert, getApps, initializeApp, type App} from 'firebase-admin/app';
import {getAuth, type Auth} from 'firebase-admin/auth';
import {getFirestore, type Firestore} from 'firebase-admin/firestore';
import {SetupError} from '../env';

let cached: {app: App; auth: Auth; db: Firestore} | null = null;

function serviceAccount(): {project_id?: string; client_email?: string; private_key?: string} {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) throw new SetupError('setup_incomplete', 'Missing server configuration: FIREBASE_SERVICE_ACCOUNT.');
  const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  try {
    const parsed = JSON.parse(json) as {project_id?: string; client_email?: string; private_key?: string};
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) throw new Error('incomplete');
    return parsed;
  } catch {
    throw new SetupError('setup_incomplete', 'FIREBASE_SERVICE_ACCOUNT must be a service-account JSON or base64 JSON.');
  }
}

export function admin(): {app: App; auth: Auth; db: Firestore} {
  if (cached) return cached;
  const credentials = serviceAccount();
  // Credentials for the wrong Firebase project would silently write to a
  // different database than the web app's UID space, so fail closed.
  const expectedProject = process.env.FIREBASE_PROJECT_ID?.trim() || 'grand-line-lab';
  if (credentials.project_id !== expectedProject) {
    throw new SetupError('project_mismatch', 'Firebase service account project does not match FIREBASE_PROJECT_ID.');
  }
  try {
    const existing = getApps().find(app => app.name === 'grand-line-lab-server');
    const app = existing ?? initializeApp({credential: cert(credentials as Parameters<typeof cert>[0]), projectId: credentials.project_id}, 'grand-line-lab-server');
    cached = {app, auth: getAuth(app), db: getFirestore(app)};
    return cached;
  } catch {
    throw new SetupError('setup_incomplete', 'Firebase Admin initialization failed.');
  }
}

export const adminDb = (): Firestore => admin().db;
export const adminAuth = (): Auth => admin().auth;
