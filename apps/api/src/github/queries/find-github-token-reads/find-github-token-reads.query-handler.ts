import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { GithubTokenResolver } from '../../application/credentials/github-token.resolver';
import type { GithubTokenReadsResponseDto } from '../../dtos/github-token.response.dto';
import { GithubTokenResponseMapper } from '../../dtos/github-token-response.mapper';
import { FindGithubTokenReadsQuery } from './find-github-token-reads.query';

@QueryHandler(FindGithubTokenReadsQuery)
export class FindGithubTokenReadsQueryHandler
  implements IQueryHandler<FindGithubTokenReadsQuery, GithubTokenReadsResponseDto[]>
{
  constructor(
    private readonly tokens: GithubTokenResolver,
    private readonly mapper: GithubTokenResponseMapper,
  ) {}

  async execute({ userId }: FindGithubTokenReadsQuery): Promise<GithubTokenReadsResponseDto[]> {
    const { items: repositories } = await this.tokens.repositoriesOf(userId, new Date());
    return repositories
      .map((repository) => this.mapper.toReads(repository))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }
}
