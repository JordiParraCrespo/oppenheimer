import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { workspaceCursor } from '../../application/organization-list-cursor.policy';
import type { OrganizationRepositoryPort } from '../../database/organization.repository.port';
import type { Workspace } from '../../domain/organization.types';
import { ORGANIZATION_REPOSITORY } from '../../organizations.di-tokens';
import { ListWorkspacesPageQuery } from './list-workspaces-page.query';

/** One page of an organization’s workspaces. */
@QueryHandler(ListWorkspacesPageQuery)
export class ListWorkspacesPageQueryHandler
  implements IQueryHandler<ListWorkspacesPageQuery, ListPage<Workspace>>
{
  constructor(
    @Inject(ORGANIZATION_REPOSITORY) private readonly organizations: OrganizationRepositoryPort,
  ) {}

  async execute({ organizationId, page }: ListWorkspacesPageQuery): Promise<ListPage<Workspace>> {
    requireOrganization(organizationId);
    return this.organizations.findWorkspacesIn(
      organizationId,
      listPageRequestOf(page, workspaceCursor),
    );
  }
}
