import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { GithubTokenResolver } from '../../application/credentials/github-token.resolver';
import type { GithubTokenResponseDto } from '../../dtos/github-token.response.dto';
import { GithubTokenResponseMapper } from '../../dtos/github-token-response.mapper';
import { FindGithubTokenQuery } from './find-github-token.query';

@QueryHandler(FindGithubTokenQuery)
export class FindGithubTokenQueryHandler
  implements IQueryHandler<FindGithubTokenQuery, GithubTokenResponseDto>
{
  constructor(
    private readonly tokens: GithubTokenResolver,
    private readonly mapper: GithubTokenResponseMapper,
    private readonly clock: Clock,
  ) {}

  async execute({ userId, tokenId }: FindGithubTokenQuery): Promise<GithubTokenResponseDto> {
    const token = await this.tokens.requireOwn(userId, tokenId);
    return this.mapper.toResponse(token, this.tokens.isUsable(token, this.clock.now().toDate()));
  }
}
