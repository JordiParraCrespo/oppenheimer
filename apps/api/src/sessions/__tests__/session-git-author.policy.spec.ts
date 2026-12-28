/**
 * Who a session's commits are signed as: its creator's name, and their e-mail
 * only once verified. The runner sets it on the session (apps/runner).
 */
import { describe, expect, it } from 'vitest';
import { sessionGitAuthor } from '../domain/launch/session-git-author.policy';

const creator = {
  firstName: 'Jordi',
  lastName: 'Parra',
  email: 'jordi@example.com',
  emailVerified: true,
};

describe('sessionGitAuthor', () => {
  it("signs a session's commits with its creator's name and verified e-mail", () => {
    expect(sessionGitAuthor(creator)).toEqual({ name: 'Jordi Parra', email: 'jordi@example.com' });
  });

  // An address the person has not proven is theirs never signs their work.
  it('leaves out an e-mail that is not verified', () => {
    expect(sessionGitAuthor({ ...creator, emailVerified: false })).toEqual({ name: 'Jordi Parra' });
  });

  // The runner hands the name to git through an environment variable.
  it('drops control characters, and signs nothing for a creator with no name', () => {
    expect(sessionGitAuthor({ ...creator, lastName: 'Parra\n' })?.name).toBe('Jordi Parra');
    expect(sessionGitAuthor({ ...creator, firstName: '', lastName: ' ' })).toBeUndefined();
  });

  // The wire bounds the name at 200 code points; a profile's two halves and a
  // provider's name are not bounded that tightly.
  it('cuts a longer name to the wire bound without splitting a character', () => {
    const name = sessionGitAuthor({ ...creator, firstName: '😀'.repeat(250) })?.name ?? '';
    expect(name).toBe('😀'.repeat(200));
    const long = sessionGitAuthor({
      ...creator,
      firstName: 'a'.repeat(150),
      lastName: 'b'.repeat(100),
    });
    expect(Array.from(long?.name ?? '')).toHaveLength(200);
  });
});
