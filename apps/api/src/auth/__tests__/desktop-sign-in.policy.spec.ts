import { answersChallenge, maySignDesktopIn } from '../domain/desktop-sign-in.policy';

/**
 * Who may sign the desktop app in, and with what. What breaks this: a code any
 * secret can exchange, and an administrator acting as someone who leaves with a session of theirs.
 */
describe('desktop sign-in policy', () => {
  it('takes only the secret the challenge was made from', () => {
    // The pair RFC 7636 gives, appendix B.
    const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
    expect(answersChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', challenge)).toBe(true);
    expect(answersChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXX', challenge)).toBe(false);
    expect(answersChallenge(challenge, challenge)).toBe(false);
  });

  it('refuses a session an administrator holds as someone', () => {
    expect(maySignDesktopIn({})).toBe(true);
    expect(maySignDesktopIn({ impersonatedBy: null })).toBe(true);
    expect(maySignDesktopIn({ impersonatedBy: 'admin-1' })).toBe(false);
  });
});
