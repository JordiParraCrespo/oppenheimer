import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { invitationCursor } from '../../application/organization-list-cursor.policy';
import type { InvitationRepositoryPort } from '../../database/invitation.repository.port';
import type { Invitation } from '../../domain/invitation.types';
import { OrganizationErrors } from '../../domain/organization.errors';
import { INVITATION_REPOSITORY } from '../../organizations.di-tokens';
import { ListMyInvitationsPageQuery } from './list-my-invitations-page.query';

/** One page of the pending invitations addressed to the caller. */
@QueryHandler(ListMyInvitationsPageQuery)
export class ListMyInvitationsPageQueryHandler
  implements IQueryHandler<ListMyInvitationsPageQuery, ListPage<Invitation>>
{
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitations: InvitationRepositoryPort,
  ) {}

  async execute({
    email,
    emailVerified,
    page,
  }: ListMyInvitationsPageQuery): Promise<ListPage<Invitation>> {
    // An address nobody proved is not theirs to read the invitations of.
    if (!emailVerified) throw new AppError(OrganizationErrors.EMAIL_VERIFICATION_REQUIRED);
    return this.invitations.findPendingForEmail(email, listPageRequestOf(page, invitationCursor));
  }
}
