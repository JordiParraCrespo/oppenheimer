import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { requireFound } from '@oppenheimer/backend-core';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { workspaceCursor } from '../../application/organization-list-cursor.policy';
import type { MemberRepositoryPort } from '../../database/member.repository.port';
import type { OrganizationRepositoryPort } from '../../database/organization.repository.port';
import type { Workspace } from '../../domain/organization.types';
import { OrganizationNotAMemberError } from '../../infrastructure/organization-error.util';
import { MEMBER_REPOSITORY, ORGANIZATION_REPOSITORY } from '../../organizations.di-tokens';
import { ListWorkspacesPageQuery } from './list-workspaces-page.query';

/** One page of an organization’s workspaces. */
@QueryHandler(ListWorkspacesPageQuery)
export class ListWorkspacesPageQueryHandler
  implements IQueryHandler<ListWorkspacesPageQuery, ListPage<Workspace>>
{
  constructor(
    @Inject(ORGANIZATION_REPOSITORY) private readonly organizations: OrganizationRepositoryPort,
    @Inject(MEMBER_REPOSITORY) private readonly members: MemberRepositoryPort,
  ) {}

  async execute({
    organizationId,
    userId,
    page,
  }: ListWorkspacesPageQuery): Promise<ListPage<Workspace>> {
    requireOrganization(organizationId);
    // Better Auth lists these to members alone, whatever role a caller holds elsewhere.
    requireFound(
      await this.members.findMembership(organizationId, userId),
      OrganizationNotAMemberError,
      { detail: 'You hold no membership in this organization.' },
    );
    return this.organizations.findWorkspacesIn(
      organizationId,
      listPageRequestOf(page, workspaceCursor),
    );
  }
}
