import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { GithubTokenResolver } from '../../application/credentials/github-token.resolver';
import { githubTokenCursor } from '../../application/github-list-cursor.policy';
import { FindGithubTokensPageQuery, type ListedGithubToken } from './find-github-tokens-page.query';

/** One page of the caller’s own GitHub tokens. */
@QueryHandler(FindGithubTokensPageQuery)
export class FindGithubTokensPageQueryHandler
  implements IQueryHandler<FindGithubTokensPageQuery, ListPage<ListedGithubToken>>
{
  constructor(
    private readonly tokens: GithubTokenResolver,
    private readonly clock: Clock,
  ) {}

  async execute({ userId, page }: FindGithubTokensPageQuery): Promise<ListPage<ListedGithubToken>> {
    const found = await this.tokens.findOwnPage(userId, listPageRequestOf(page, githubTokenCursor));
    const now = this.clock.now().toDate();
    return {
      ...found,
      items: found.items.map((token) => ({ token, usable: this.tokens.isUsable(token, now) })),
    };
  }
}
