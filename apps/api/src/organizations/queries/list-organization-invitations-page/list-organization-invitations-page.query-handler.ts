import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { invitationCursor } from '../../application/organization-list-cursor.policy';
import type { InvitationRepositoryPort } from '../../database/invitation.repository.port';
import type { Invitation } from '../../domain/invitation.types';
import { INVITATION_REPOSITORY } from '../../organizations.di-tokens';
import { ListOrganizationInvitationsPageQuery } from './list-organization-invitations-page.query';

/** One page of an organization’s pending invitations. */
@QueryHandler(ListOrganizationInvitationsPageQuery)
export class ListOrganizationInvitationsPageQueryHandler
  implements IQueryHandler<ListOrganizationInvitationsPageQuery, ListPage<Invitation>>
{
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitations: InvitationRepositoryPort,
  ) {}

  async execute({
    organizationId,
    page,
  }: ListOrganizationInvitationsPageQuery): Promise<ListPage<Invitation>> {
    return this.invitations.findPendingForOrganization(
      organizationId,
      listPageRequestOf(page, invitationCursor),
    );
  }
}
