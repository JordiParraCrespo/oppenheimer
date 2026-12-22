import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { invitationCursor } from '../../application/organization-list-cursor.policy';
import type { InvitationRepositoryPort } from '../../database/invitation.repository.port';
import type { MemberRepositoryPort } from '../../database/member.repository.port';
import type { Invitation } from '../../domain/invitation.types';
import { OrganizationNotAMemberError } from '../../infrastructure/organization-error.util';
import { INVITATION_REPOSITORY, MEMBER_REPOSITORY } from '../../organizations.di-tokens';
import { ListOrganizationInvitationsPageQuery } from './list-organization-invitations-page.query';

/** One page of an organization’s pending invitations. */
@QueryHandler(ListOrganizationInvitationsPageQuery)
export class ListOrganizationInvitationsPageQueryHandler
  implements IQueryHandler<ListOrganizationInvitationsPageQuery, ListPage<Invitation>>
{
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitations: InvitationRepositoryPort,
    @Inject(MEMBER_REPOSITORY) private readonly members: MemberRepositoryPort,
  ) {}

  async execute({
    organizationId,
    userId,
    page,
  }: ListOrganizationInvitationsPageQuery): Promise<ListPage<Invitation>> {
    // Better Auth lists these to members alone, whatever role a caller holds elsewhere.
    requireFound(
      await this.members.findMembership(organizationId, userId),
      OrganizationNotAMemberError,
      { detail: 'You hold no membership in this organization.' },
    );
    return this.invitations.findPendingForOrganization(
      organizationId,
      listPageRequestOf(page, invitationCursor),
    );
  }
}
