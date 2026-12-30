import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { hostCursor } from '../../application/host-list-cursor.policy';
import { type HostRead, HostReadResolver } from '../../application/overview/host-read.resolver';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import { HOST_REPOSITORY } from '../../hosts.di-tokens';
import { FindHostsPageQuery } from './find-hosts-page.query';

/** One page of the hosts the caller reaches; what runs on them is read for that page alone. */
@QueryHandler(FindHostsPageQuery)
export class FindHostsPageQueryHandler
  implements IQueryHandler<FindHostsPageQuery, ListPage<HostRead>>
{
  constructor(
    @Inject(HOST_REPOSITORY) private readonly hosts: HostRepositoryPort,
    private readonly reads: HostReadResolver,
  ) {}

  async execute({ scope, includeUnpaired, page }: FindHostsPageQuery): Promise<ListPage<HostRead>> {
    const found = await this.hosts.findPageWithPresence(
      scope,
      { includeUnpaired },
      listPageRequestOf(page, hostCursor),
    );
    return { ...found, items: await this.reads.read(found.items) };
  }
}
