import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { CredentialReachPolicy } from '../../application/credential-reach.policy';
import type { WorkspaceAuthPort } from '../../infrastructure/workspace-auth.port';
import { WORKSPACE_AUTH } from '../../organizations.di-tokens';
import { AddWorkspaceMemberCommand } from './add-workspace-member.command';

@CommandHandler(AddWorkspaceMemberCommand)
export class AddWorkspaceMemberCommandHandler
  implements ICommandHandler<AddWorkspaceMemberCommand, void>
{
  constructor(
    @Inject(WORKSPACE_AUTH)
    private readonly workspaces: WorkspaceAuthPort,
    private readonly reach: CredentialReachPolicy,
  ) {}

  async execute(command: AddWorkspaceMemberCommand): Promise<void> {
    await this.reach.requireWorkspace(command.resourceScope, command.workspaceId);
    await this.workspaces.addMember(command.headers, command.workspaceId, command.userId);
  }
}
