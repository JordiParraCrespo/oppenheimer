import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { GithubTokenRepositoryPort } from '../../database/github-token.repository.port';
import type { GithubUserGrantRepositoryPort } from '../../database/github-user-grant.repository.port';
import { githubAccountIdOf } from '../../domain/github-user-ids.policy';
import { GITHUB_TOKEN_REPOSITORY, GITHUB_USER_GRANT_REPOSITORY } from '../../github.di-tokens';
import { FindGithubAccountIdQuery } from './find-github-account-id.query';

/** The person's GitHub user id (`githubAccountIdOf`), or null when they connected no account. */
@QueryHandler(FindGithubAccountIdQuery)
export class FindGithubAccountIdQueryHandler
  implements IQueryHandler<FindGithubAccountIdQuery, string | null>
{
  constructor(
    @Inject(GITHUB_USER_GRANT_REPOSITORY)
    private readonly grants: GithubUserGrantRepositoryPort,
    @Inject(GITHUB_TOKEN_REPOSITORY)
    private readonly tokens: GithubTokenRepositoryPort,
  ) {}

  async execute({ userId }: FindGithubAccountIdQuery): Promise<string | null> {
    const [grant, tokens] = await Promise.all([
      this.grants.findByUserId(userId),
      this.tokens.findOwn(userId),
    ]);
    return githubAccountIdOf(grant.isSome() ? grant.unwrap().githubUserId : null, tokens);
  }
}
