import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { GithubTokenResolver } from '../../application/credentials/github-token.resolver';
import type { TokenRepository } from '../../domain/github-token.types';
import { FindGithubTokenReadsPageQuery } from './find-github-token-reads-page.query';

/** Every repository the caller’s tokens open: which token reads one is settled over all of them, so the page is cut from the answer. */
@QueryHandler(FindGithubTokenReadsPageQuery)
export class FindGithubTokenReadsPageQueryHandler
  implements IQueryHandler<FindGithubTokenReadsPageQuery, TokenRepository[]>
{
  constructor(private readonly tokens: GithubTokenResolver) {}

  async execute({ userId }: FindGithubTokenReadsPageQuery): Promise<TokenRepository[]> {
    return this.tokens.repositoriesOf(userId, new Date());
  }
}
