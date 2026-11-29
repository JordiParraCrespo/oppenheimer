import { describe, expect, it, vi } from 'vitest';
import type { GithubTokenRepositoryPort } from '../../../database/github-token.repository.port';
import type { GithubUserGrantRepositoryPort } from '../../../database/github-user-grant.repository.port';
import { GithubTokenMapper } from '../../../github-token.mapper';
import { FindGithubUserIdsQuery } from '../find-github-user-ids.query';
import { FindGithubUserIdsQueryHandler } from '../find-github-user-ids.query-handler';

/**
 * The GitHub accounts a person acts as: the one they connected and the one
 * behind each token they added, by user id, each once. What decides that a
 * comment is their agent's own.
 */
function handler(grant: number | null, tokens: number[]) {
  const grants = {
    findByUserId: vi.fn().mockResolvedValue(grant === null ? null : { githubUserId: grant }),
  } as unknown as GithubUserGrantRepositoryPort;
  const store = {
    findOwn: vi.fn().mockResolvedValue(tokens.map((githubUserId) => ({ githubUserId }))),
  } as unknown as GithubTokenRepositoryPort;
  return {
    run: new FindGithubUserIdsQueryHandler(grants, store, new GithubTokenMapper()),
    grants,
    store,
  };
}

describe('FindGithubUserIdsQueryHandler', () => {
  it("answers the connected account's id and every token's, each once", async () => {
    const { run, grants, store } = handler(5101, [5101, 7702]);
    expect(await run.execute(new FindGithubUserIdsQuery({ userId: 'user-pau' }))).toEqual([
      '5101',
      '7702',
    ]);
    expect(grants.findByUserId).toHaveBeenCalledWith('user-pau');
    expect(store.findOwn).toHaveBeenCalledWith('user-pau');
  });

  it('answers none for a person who connected nothing', async () => {
    const { run } = handler(null, []);
    expect(await run.execute(new FindGithubUserIdsQuery({ userId: 'user-ana' }))).toEqual([]);
  });
});
