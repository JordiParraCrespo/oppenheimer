import type { UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  githubTokenRepositoryFake,
  githubUserGrantRepositoryFake,
} from '../../../__tests__/github-ports.spec-support';
import type { GithubTokenRecord } from '../../../database/github-token.repository.port';
import type { GithubUserGrantRecord } from '../../../database/github-user-grant.repository.port';
import { FindGithubAccountIdQuery } from '../find-github-account-id.query';
import { FindGithubAccountIdQueryHandler } from '../find-github-account-id.query-handler';

/**
 * The one GitHub account a person is known by, which says an ask on GitHub is
 * theirs. What breaks this: a second token, of an account they share, speaking
 * for them; or the account of a person who connected none read as somebody's.
 */
const AT = new Date('2026-12-01T10:00:00Z');
const userId = testId<UserId>('user-pau');

const grantOf = (githubUserId: number): GithubUserGrantRecord => ({
  userId,
  githubUserId,
  login: 'pau',
  accessTokenSealed: Buffer.from('sealed'),
  accessExpiresAt: null,
  refreshTokenSealed: null,
  refreshExpiresAt: null,
});

const tokenOf = (githubUserId: number): GithubTokenRecord => ({
  id: `token-${githubUserId}`,
  userId,
  label: 'Laptop',
  kind: 'classic',
  githubUserId,
  login: 'pau',
  tokenSealed: Buffer.from('sealed'),
  scopes: 'repo',
  expiresAt: null,
  repositories: [],
  stoppedShort: false,
  checkedAt: AT,
  refusedAt: null,
  createdAt: AT,
});

async function accountOf(grant: number | null, tokens: number[]) {
  const grants = githubUserGrantRepositoryFake({
    findByUserId: async () => (grant === null ? None : Some(grantOf(grant))),
  });
  const store = githubTokenRepositoryFake({ findOwn: async () => tokens.map(tokenOf) });
  const found = await new FindGithubAccountIdQueryHandler(grants, store).execute(
    new FindGithubAccountIdQuery({ userId }),
  );
  expect(grants.findByUserId).toHaveBeenCalledWith(userId);
  expect(store.findOwn).toHaveBeenCalledWith(userId);
  return found;
}

describe('FindGithubAccountIdQueryHandler', () => {
  it('answers the connected account, never a token’s beside it', async () => {
    expect(await accountOf(5101, [7702])).toBe('5101');
  });

  it('answers the oldest token’s account without a connected one', async () => {
    expect(await accountOf(null, [7702, 8803])).toBe('7702');
  });

  it('answers none for a person who connected nothing', async () => {
    expect(await accountOf(null, [])).toBeNull();
  });
});
