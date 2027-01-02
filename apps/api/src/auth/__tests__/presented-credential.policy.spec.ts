/**
 * What counts as a presented credential, and whether its owner agrees with the
 * account a request names: one rule that account selection (on Better Auth's
 * routes) and `CredentialScopeResolver` (everywhere else) both apply.
 */
import {
  actorMatchesNamed,
  bearerIdentity,
  presentedCredential,
} from '../domain/presented-credential.policy';

describe('presentedCredential', () => {
  it('reads a non-blank x-api-key first, then a bearer', () => {
    expect(presentedCredential({ 'x-api-key': ' opp_key ', authorization: 'Bearer b' })).toEqual({
      secret: 'opp_key',
      header: 'x-api-key',
    });
    expect(presentedCredential({ 'x-api-key': '  ', authorization: 'Bearer b' })).toEqual({
      secret: 'b',
      header: 'authorization',
    });
    expect(presentedCredential({ authorization: 'bearer  b c ' })?.secret).toBe('b c');
  });

  // Breaks when `Authorization: Basic` counts as a credential: selection would
  // then skip the cookies and the guard would act as the default account.
  it('presents nothing for another scheme or an empty bearer', () => {
    expect(presentedCredential({ authorization: 'Basic dXNlcjpwYXNz' })).toBeNull();
    expect(presentedCredential({ authorization: 'Bearer   ' })).toBeNull();
    expect(presentedCredential({})).toBeNull();
  });
});

describe('bearerIdentity', () => {
  // Regression: each way of writing one session token was a credential of its own.
  it('is the session token, bare, signed or percent-encoded', () => {
    for (const written of ['tok', 'tok.c2ln', 'tok.c2ln%3D', '%74ok.c2ln%3D', 't%6Fk.c2ln%3D']) {
      expect(bearerIdentity(written)).toBe('tok');
    }
  });

  it('leaves alone what holds no token and signature', () => {
    for (const written of ['opaque', '100%', '.c2ln', 'a%2Eb']) {
      expect(bearerIdentity(written)).toBe(written);
    }
    expect(bearerIdentity('100%.c2ln')).toBe('100%');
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
