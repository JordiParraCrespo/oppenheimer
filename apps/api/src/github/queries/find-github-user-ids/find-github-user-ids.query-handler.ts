import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { GithubTokenRepositoryPort } from '../../database/github-token.repository.port';
import type { GithubUserGrantRepositoryPort } from '../../database/github-user-grant.repository.port';
import { GITHUB_TOKEN_REPOSITORY, GITHUB_USER_GRANT_REPOSITORY } from '../../github.di-tokens';
import { FindGithubUserIdsQuery } from './find-github-user-ids.query';

/** The person's GitHub user ids, as strings, each once; none when they connected none. */
@QueryHandler(FindGithubUserIdsQuery)
export class FindGithubUserIdsQueryHandler
  implements IQueryHandler<FindGithubUserIdsQuery, string[]>
{
  constructor(
    @Inject(GITHUB_USER_GRANT_REPOSITORY)
    private readonly grants: GithubUserGrantRepositoryPort,
    @Inject(GITHUB_TOKEN_REPOSITORY)
    private readonly tokens: GithubTokenRepositoryPort,
  ) {}

  async execute({ userId }: FindGithubUserIdsQuery): Promise<string[]> {
    const [grant, tokens] = await Promise.all([
      this.grants.findByUserId(userId),
      this.tokens.findOwn(userId),
    ]);
    const ids = [grant?.githubUserId, ...tokens.map((token) => token.githubUserId)];
    return [...new Set(ids.filter((id): id is number => id != null).map(String))];
  }
}
