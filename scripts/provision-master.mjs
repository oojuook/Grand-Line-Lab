#!/usr/bin/env node
// Trusted operator tooling only. Never import into the browser or run in CI.
import {applicationDefault, initializeApp, deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {masterClaimPlan, parseArguments, validateMasterEmail} from './master-policy.mjs';

let app;
try {
  const {uid, apply} = parseArguments(process.argv.slice(2));
  const email = validateMasterEmail(process.env.MASTER_EMAIL);
  // ADC is provided externally by the operator. No credential discovery over
  // remote shells, bundled credential files, or service-account key creation.
  app = initializeApp({credential: applicationDefault(), projectId: 'grand-line-lab'});
  const auth = getAuth(app);
  const user = await auth.getUser(uid);
  const byEmail = await auth.getUserByEmail(email);
  if (byEmail.uid !== uid) throw new Error('Email lookup UID mismatch.');
  const proposed = masterClaimPlan(user, email, uid);
  console.log(JSON.stringify({mode: apply ? 'apply' : 'dry-run', projectId: 'grand-line-lab', uid,
    authorizedEmail: email, verifiedGoogle: true, existingClaims: user.customClaims ?? {}, proposedClaims: proposed}, null, 2));
  if (!apply) {
    console.log('Dry run only: no claims changed. Review UID/email/project; rerun with --apply on the trusted operator machine.');
  } else {
    // Re-read just before writing; preserve the latest unrelated claims.
    // Firebase has no compare-and-set for custom claims: serialize all role
    // provisioning with other operators to avoid concurrent claim writes.
    const fresh = await auth.getUser(uid);
    const freshByEmail = await auth.getUserByEmail(email);
    if (freshByEmail.uid !== uid) throw new Error('Email lookup UID changed.');
    const claims = masterClaimPlan(fresh, email, uid);
    if (fresh.customClaims?.master === true) console.log('Master is already true; no write required.');
    else {
      await auth.setCustomUserClaims(uid, claims);
      console.log('Master claim granted. Sign in with Google and use Refresh role to obtain a new ID token.');
    }
  }
} catch (error) {
  console.error(`Provisioning refused/failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (app) await deleteApp(app);
}
