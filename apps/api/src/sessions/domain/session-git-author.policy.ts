import type { GitAuthor } from '@oppenheimer/shared/protocol';

/** What a session's git author is read from: its creator's user row. */
export interface GitAuthorSource {
  firstName: string;
  lastName: string;
  email: string;
  emailVerified: boolean;
}

/**
 * Who a session's commits are by: its creator's name, and their e-mail only
 * once it is verified, so a session never signs work with an address its
 * owner has not proven is theirs. A creator with no name signs nothing here,
 * and the host's own git configuration signs instead.
 */
export function sessionGitAuthor(creator: GitAuthorSource): GitAuthor | undefined {
  const name = `${creator.firstName} ${creator.lastName}`.replace(/\p{Cc}/gu, '').trim();
  if (!name) return undefined;
  return creator.emailVerified && creator.email ? { name, email: creator.email } : { name };
}
