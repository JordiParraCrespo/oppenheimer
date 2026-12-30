import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { GithubTokenResolver } from '../../application/credentials/github-token.resolver';
import type { TokenRepository } from '../../domain/github-token.types';
import type { GithubListRead } from '../../infrastructure/github-app.port';
import { FindGithubTokenReadsPageQuery } from './find-github-token-reads-page.query';

/** Every repository the caller’s tokens open: which token reads one is settled over all of them, so the page is cut from the answer. */
@QueryHandler(FindGithubTokenReadsPageQuery)
export class FindGithubTokenReadsPageQueryHandler
  implements IQueryHandler<FindGithubTokenReadsPageQuery, GithubListRead<TokenRepository>>
{
  constructor(
    private readonly tokens: GithubTokenResolver,
    private readonly clock: Clock,
  ) {}

  async execute({
    userId,
  }: FindGithubTokenReadsPageQuery): Promise<GithubListRead<TokenRepository>> {
    return this.tokens.repositoriesOf(userId, this.clock.now().toDate());
  }
}
