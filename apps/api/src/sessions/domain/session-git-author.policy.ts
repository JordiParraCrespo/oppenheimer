import { FIELD_BOUNDS } from '@oppenheimer/shared';
import type { GitAuthor } from '@oppenheimer/shared/protocol';

/** `gitAuthorSchema`'s bound on the name: a display name's. */
const GIT_AUTHOR_NAME_MAX = FIELD_BOUNDS.displayName.max;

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
 * owner has not proven is theirs (the runner then signs with an empty one). A creator with no name signs nothing here,
 * and the host's own git configuration signs instead.
 */
export function sessionGitAuthor(creator: GitAuthorSource): GitAuthor | undefined {
  const full = `${creator.firstName} ${creator.lastName}`.replace(/\p{Cc}/gu, '').trim();
  // Within the wire's bound, cut on code points so no surrogate pair is split.
  const name = Array.from(full).slice(0, GIT_AUTHOR_NAME_MAX).join('').trim();
  if (!name) return undefined;
  return creator.emailVerified && creator.email ? { name, email: creator.email } : { name };
}
