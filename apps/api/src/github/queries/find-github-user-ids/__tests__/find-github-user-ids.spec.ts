import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  githubTokenRepositoryFake,
  githubUserGrantRepositoryFake,
} from '../../../__tests__/github-ports.spec-support';
import type { GithubTokenRecord } from '../../../database/github-token.repository.port';
import type { GithubUserGrantRecord } from '../../../database/github-user-grant.repository.port';
import { FindGithubUserIdsQuery } from '../find-github-user-ids.query';
import { FindGithubUserIdsQueryHandler } from '../find-github-user-ids.query-handler';

/**
 * The GitHub accounts a person acts as: the one they connected and the one
 * behind each token they added, by user id, each once. What decides that a
 * comment is their agent's own.
 */
const CHECKED_AT = new Date('2026-12-01T10:00:00Z');

function grantOf(githubUserId: number): GithubUserGrantRecord {
  return {
    userId: testId('user-pau'),
    githubUserId,
    login: 'pau',
    accessTokenSealed: Buffer.from('sealed'),
    accessExpiresAt: null,
    refreshTokenSealed: null,
    refreshExpiresAt: null,
  };
}

function tokenOf(githubUserId: number): GithubTokenRecord {
  return {
    id: `token-${githubUserId}`,
    userId: testId('user-pau'),
    label: 'Laptop',
    kind: 'classic',
    githubUserId,
    login: 'pau',
    tokenSealed: Buffer.from('sealed'),
    scopes: 'repo',
    expiresAt: null,
    repositories: [],
    stoppedShort: false,
    checkedAt: CHECKED_AT,
    refusedAt: null,
    createdAt: CHECKED_AT,
  };
}

function handler(grant: number | null, tokens: number[]) {
  const grants = githubUserGrantRepositoryFake({
    findByUserId: async () => (grant === null ? None : Some(grantOf(grant))),
  });
  const store = githubTokenRepositoryFake({
    findOwn: async () => tokens.map(tokenOf),
  });
  return {
    run: new FindGithubUserIdsQueryHandler(grants, store),
    grants,
    store,
  };
}

describe('FindGithubUserIdsQueryHandler', () => {
  it("answers the connected account's id and every token's, each once", async () => {
    const { run, grants, store } = handler(5101, [5101, 7702]);
    expect(await run.execute(new FindGithubUserIdsQuery({ userId: testId('user-pau') }))).toEqual([
      '5101',
      '7702',
    ]);
    expect(grants.findByUserId).toHaveBeenCalledWith('user-pau');
    expect(store.findOwn).toHaveBeenCalledWith('user-pau');
  });

  it('answers the connected account’s id to a person with no token', async () => {
    const { run } = handler(5101, []);
    expect(await run.execute(new FindGithubUserIdsQuery({ userId: testId('user-pau') }))).toEqual([
      '5101',
    ]);
  });

  it('answers none for a person who connected nothing', async () => {
    const { run } = handler(null, []);
    expect(await run.execute(new FindGithubUserIdsQuery({ userId: testId('user-ana') }))).toEqual(
      [],
    );
  });
});
