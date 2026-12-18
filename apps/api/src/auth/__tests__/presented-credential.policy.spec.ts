/**
 * What counts as a presented credential, and whether its owner agrees with the
 * account a request names: one rule that account selection (on Better Auth's
 * routes) and `CredentialScopeResolver` (everywhere else) both apply.
 */
import { actorMatchesNamed, presentedCredential } from '../domain/presented-credential.policy';

describe('presentedCredential', () => {
  it('reads a non-blank x-api-key first, then a bearer', () => {
    expect(presentedCredential({ 'x-api-key': ' opp_key ', authorization: 'Bearer b' })).toBe(
      'opp_key',
    );
    expect(presentedCredential({ 'x-api-key': '  ', authorization: 'Bearer b' })).toBe('b');
    expect(presentedCredential({ authorization: 'bearer  b c ' })).toBe('b c');
  });

  // Breaks when `Authorization: Basic` counts as a credential: selection would
  // then skip the cookies and the guard would act as the default account.
  it('presents nothing for another scheme or an empty bearer', () => {
    expect(presentedCredential({ authorization: 'Basic dXNlcjpwYXNz' })).toBeNull();
    expect(presentedCredential({ authorization: 'Bearer   ' })).toBeNull();
    expect(presentedCredential({})).toBeNull();
  });
});

describe('actorMatchesNamed', () => {
  it('agrees only with the same user', () => {
    expect(actorMatchesNamed('a', 'a')).toBe(true);
    expect(actorMatchesNamed('a', 'b')).toBe(false);
  });

  it('agrees with no name for a credential that acts for nobody', () => {
    expect(actorMatchesNamed('a', null)).toBe(false);
    expect(actorMatchesNamed('a', undefined)).toBe(false);
  });
});
