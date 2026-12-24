import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { workspaceCursor } from '../../application/organization-list-cursor.policy';
import type { OrganizationRepositoryPort } from '../../database/organization.repository.port';
import type { Workspace } from '../../domain/organization.types';
import { ORGANIZATION_REPOSITORY } from '../../organizations.di-tokens';
import { ListMyWorkspacesPageQuery } from './list-my-workspaces-page.query';

/** One page of the workspaces the caller is in, of those their credential may see. */
@QueryHandler(ListMyWorkspacesPageQuery)
export class ListMyWorkspacesPageQueryHandler
  implements IQueryHandler<ListMyWorkspacesPageQuery, ListPage<Workspace>>
{
  constructor(
    @Inject(ORGANIZATION_REPOSITORY) private readonly organizations: OrganizationRepositoryPort,
  ) {}

  async execute({
    userId,
    resourceScope,
    page,
  }: ListMyWorkspacesPageQuery): Promise<ListPage<Workspace>> {
    return this.organizations.findWorkspacesOf(
      { userId, allowed: resourceScope?.organizationIds ?? null },
      listPageRequestOf(page, workspaceCursor),
    );
  }
}
