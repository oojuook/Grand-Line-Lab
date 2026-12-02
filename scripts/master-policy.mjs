export function parseArguments(args) {
  let apply = false;
  let uid;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--apply' && !apply) apply = true;
    else if (args[i] === '--uid' && uid === undefined) uid = args[++i];
    else throw new Error('Usage: node scripts/provision-master.mjs --uid <Firebase UID> [--apply]');
  }
  if (!uid || uid.startsWith('--') || uid.trim() !== uid || uid.length > 128) {
    throw new Error('An explicit exact Firebase UID is required via --uid.');
  }
  return {apply, uid};
}

export function validateMasterEmail(email) {
  if (!email || email.trim() !== email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('MASTER_EMAIL must be an explicit exact authorized email (no whitespace).');
  }
  return email; // Deliberately no trimming or case normalization.
}

export function masterClaimPlan(user, email, uid) {
  validateMasterEmail(email);
  if (user.uid !== uid) throw new Error('UID mismatch; refusing to grant a claim.');
  if (user.disabled) throw new Error('Disabled user; refusing to grant a claim.');
  if (user.email !== email) throw new Error('Exact authorized email mismatch.');
  if (user.emailVerified !== true) throw new Error('Email must be verified.');
  if (!user.providerData.some(provider => provider.providerId === 'google.com' && provider.email === email)) {
    throw new Error('An exact-email google.com identity must be linked.');
  }
  return {...user.customClaims, master: true};
}
