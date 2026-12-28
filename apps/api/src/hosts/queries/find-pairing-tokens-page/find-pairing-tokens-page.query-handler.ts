import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { pairingTokenCursor } from '../../application/host-list-cursor.policy';
import type { HostPairingTokenRepositoryPort } from '../../database/host-pairing-token.repository.port';
import type { HostPairingTokenEntity } from '../../domain/pairing/host-pairing-token.entity';
import { HOST_PAIRING_TOKEN_REPOSITORY } from '../../hosts.di-tokens';
import { FindPairingTokensPageQuery } from './find-pairing-tokens-page.query';

/** One page of the pairing tokens the caller minted. */
@QueryHandler(FindPairingTokensPageQuery)
export class FindPairingTokensPageQueryHandler
  implements IQueryHandler<FindPairingTokensPageQuery, ListPage<HostPairingTokenEntity>>
{
  constructor(
    @Inject(HOST_PAIRING_TOKEN_REPOSITORY) private readonly tokens: HostPairingTokenRepositoryPort,
  ) {}

  async execute({
    scope,
    page,
  }: FindPairingTokensPageQuery): Promise<ListPage<HostPairingTokenEntity>> {
    return this.tokens.findPage(scope, listPageRequestOf(page, pairingTokenCursor));
  }
}
