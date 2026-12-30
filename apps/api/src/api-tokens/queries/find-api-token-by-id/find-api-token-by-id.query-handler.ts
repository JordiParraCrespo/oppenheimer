import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import { API_TOKEN_REPOSITORY } from '../../api-tokens.di-tokens';
import { ApiTokenNotFoundError } from '../../application/api-token-errors.factory';
import type { ApiTokenRepositoryPort } from '../../database/api-token.repository.port';
import type { ApiTokenEntity } from '../../domain/api-token.entity';
import { FindApiTokenByIdQuery } from './find-api-token-by-id.query';

@QueryHandler(FindApiTokenByIdQuery)
export class FindApiTokenByIdQueryHandler
  implements IQueryHandler<FindApiTokenByIdQuery, ApiTokenEntity>
{
  constructor(
    @Inject(API_TOKEN_REPOSITORY)
    private readonly apiTokens: ApiTokenRepositoryPort,
  ) {}

  async execute(query: FindApiTokenByIdQuery): Promise<ApiTokenEntity> {
    const found = await this.apiTokens.findOneById(query.tokenId);
    const token = requireFound(found, ApiTokenNotFoundError);
    // A token belonging to someone else is reported as missing rather than
    // forbidden, so token ids cannot be probed for existence.
    if (token.userId !== query.userId) throw new ApiTokenNotFoundError();

    return token;
  }
}
