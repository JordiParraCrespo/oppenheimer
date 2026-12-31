import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { GithubTokenResolver } from '../../application/credentials/github-token.resolver';
import type { GithubTokenResponseDto } from '../../dtos/github-token.response.dto';
import { GithubTokenResponseMapper } from '../../dtos/github-token-response.mapper';
import { FindGithubTokensQuery } from './find-github-tokens.query';

@QueryHandler(FindGithubTokensQuery)
export class FindGithubTokensQueryHandler
  implements IQueryHandler<FindGithubTokensQuery, GithubTokenResponseDto[]>
{
  constructor(
    private readonly tokens: GithubTokenResolver,
    private readonly mapper: GithubTokenResponseMapper,
    private readonly clock: Clock,
  ) {}

  async execute({ userId }: FindGithubTokensQuery): Promise<GithubTokenResponseDto[]> {
    const now = this.clock.now().toDate();
    const own = await this.tokens.findOwn(userId);
    return own.map((token) => this.mapper.toResponse(token, this.tokens.isUsable(token, now)));
  }
}
