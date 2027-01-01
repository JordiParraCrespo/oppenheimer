import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { CredentialReachPolicy } from '../../application/credential-reach.policy';
import type { InvitationAuthPort } from '../../infrastructure/invitation-auth.port';
import { INVITATION_AUTH } from '../../organizations.di-tokens';
import { RejectInvitationCommand } from './reject-invitation.command';

@CommandHandler(RejectInvitationCommand)
export class RejectInvitationCommandHandler
  implements ICommandHandler<RejectInvitationCommand, AggregateID>
{
  constructor(
    @Inject(INVITATION_AUTH)
    private readonly invitations: InvitationAuthPort,
    private readonly reach: CredentialReachPolicy,
  ) {}

  async execute(command: RejectInvitationCommand): Promise<AggregateID> {
    await this.reach.requireInvitation(command.resourceScope, command.invitationId);
    await this.invitations.reject(command.headers, command.invitationId);
    return command.invitationId;
  }
}
