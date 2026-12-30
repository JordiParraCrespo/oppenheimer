import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { API_TOKEN_REPOSITORY } from '../../api-tokens.di-tokens';
import { apiTokenCursor } from '../../application/api-token-cursor.policy';
import type { ApiTokenRepositoryPort } from '../../database/api-token.repository.port';
import type { ApiTokenEntity } from '../../domain/api-token.entity';
import { FindApiTokensPageQuery } from './find-api-tokens-page.query';

/** One page of the caller’s API tokens, revoked and expired ones included. */
@QueryHandler(FindApiTokensPageQuery)
export class FindApiTokensPageQueryHandler
  implements IQueryHandler<FindApiTokensPageQuery, ListPage<ApiTokenEntity>>
{
  constructor(
    @Inject(API_TOKEN_REPOSITORY)
    private readonly apiTokens: ApiTokenRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({
    userId,
    state,
    page,
  }: FindApiTokensPageQuery): Promise<ListPage<ApiTokenEntity>> {
    return this.apiTokens.findPageForUser(
      userId,
      { state, now: this.clock.now().toDate() },
      listPageRequestOf(page, apiTokenCursor),
    );
  }
}
