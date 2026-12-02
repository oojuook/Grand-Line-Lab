import {describe, expect, it} from 'vitest';
// @ts-expect-error Operator tooling is intentionally plain Node ESM, not browser TS.
import {masterClaimPlan, parseArguments, validateMasterEmail} from '../../scripts/master-policy.mjs';

const email = 'operator@example.test';
const user = {uid: 'uid', email, emailVerified: true, disabled: false, providerData: [{providerId: 'google.com', email}], customClaims: {existing: 'keep', master: false}};
describe('trusted operator master provisioning policy (no SDK/credentials/network)', () => {
  it('defaults to dry-run and requires explicit apply', () => {
    expect(parseArguments(['--uid', 'uid'])).toEqual({uid: 'uid', apply: false});
    expect(parseArguments(['--apply', '--uid', 'uid'])).toEqual({uid: 'uid', apply: true});
  });
  it.each([[], ['--uid'], ['--uid', '--apply'], ['--uid', 'uid', '--force'], ['--uid', 'uid', '--uid', 'other']].map(args => ({args})))('rejects unsafe arguments $args', ({args}) => expect(() => parseArguments(args)).toThrow());
  it.each([undefined, '', ' operator@example.test', 'operator@example.test ', 'not-email'])('requires explicit exact MASTER_EMAIL %s', value => expect(() => validateMasterEmail(value)).toThrow());
  it('preserves unrelated claims', () => expect(masterClaimPlan(user, email, 'uid')).toEqual({existing: 'keep', master: true}));
  it('rejects UID mismatch', () => expect(() => masterClaimPlan(user, email, 'other')).toThrow('UID'));
  it('rejects email case differences rather than normalizing', () => expect(() => masterClaimPlan(user, 'Operator@example.test', 'uid')).toThrow('email mismatch'));
  it('rejects unverified email', () => expect(() => masterClaimPlan({...user, emailVerified: false}, email, 'uid')).toThrow('verified'));
  it('rejects disabled accounts', () => expect(() => masterClaimPlan({...user, disabled: true}, email, 'uid')).toThrow('Disabled'));
  it('rejects non-Google identities', () => expect(() => masterClaimPlan({...user, providerData: [{providerId: 'password', email}]}, email, 'uid')).toThrow('google.com'));
  it('rejects mismatched Google linked email', () => expect(() => masterClaimPlan({...user, providerData: [{providerId: 'google.com', email: 'other@example.test'}]}, email, 'uid')).toThrow('exact-email'));
});
