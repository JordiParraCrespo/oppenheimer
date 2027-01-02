import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { CredentialReachPolicy } from '../../application/credential-reach.policy';
import type { InvitationResponseDto } from '../../dtos/organization.response.dto';
import type { InvitationAuthPort } from '../../infrastructure/invitation-auth.port';
import { INVITATION_AUTH } from '../../organizations.di-tokens';
import { GetInvitationQuery } from './get-invitation.query';

@QueryHandler(GetInvitationQuery)
export class GetInvitationQueryHandler
  implements IQueryHandler<GetInvitationQuery, InvitationResponseDto>
{
  constructor(
    @Inject(INVITATION_AUTH)
    private readonly invitations: InvitationAuthPort,
    private readonly reach: CredentialReachPolicy,
  ) {}

  async execute(query: GetInvitationQuery): Promise<InvitationResponseDto> {
    await this.reach.requireInvitation(query.resourceScope, query.invitationId);
    return this.invitations.get(query.headers, query.invitationId);
  }
}
