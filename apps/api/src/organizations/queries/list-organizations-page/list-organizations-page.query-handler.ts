import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { organizationCursor } from '../../application/organization-list-cursor.policy';
import type { OrganizationRepositoryPort } from '../../database/organization.repository.port';
import type { Organization } from '../../domain/organization.types';
import { ORGANIZATION_REPOSITORY } from '../../organizations.di-tokens';
import { ListOrganizationsPageQuery } from './list-organizations-page.query';

/** One page of the organizations the caller belongs to, of those their credential may see. */
@QueryHandler(ListOrganizationsPageQuery)
export class ListOrganizationsPageQueryHandler
  implements IQueryHandler<ListOrganizationsPageQuery, ListPage<Organization>>
{
  constructor(
    @Inject(ORGANIZATION_REPOSITORY) private readonly organizations: OrganizationRepositoryPort,
  ) {}

  async execute({
    userId,
    resourceScope,
    page,
  }: ListOrganizationsPageQuery): Promise<ListPage<Organization>> {
    return this.organizations.findOrganizationsOf(
      { userId, allowed: resourceScope?.organizationIds ?? null },
      listPageRequestOf(page, organizationCursor),
    );
  }
}
