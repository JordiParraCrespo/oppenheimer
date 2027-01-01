import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { CredentialReachPolicy } from '../../application/credential-reach.policy';
import type { WorkspaceAuthPort } from '../../infrastructure/workspace-auth.port';
import { WORKSPACE_AUTH } from '../../organizations.di-tokens';
import { RemoveWorkspaceMemberCommand } from './remove-workspace-member.command';

/** Takes someone out of a workspace; they stay in the organization. */
@CommandHandler(RemoveWorkspaceMemberCommand)
export class RemoveWorkspaceMemberCommandHandler
  implements ICommandHandler<RemoveWorkspaceMemberCommand, void>
{
  constructor(
    @Inject(WORKSPACE_AUTH)
    private readonly workspaces: WorkspaceAuthPort,
    private readonly reach: CredentialReachPolicy,
  ) {}

  async execute(command: RemoveWorkspaceMemberCommand): Promise<void> {
    await this.reach.requireWorkspace(command.resourceScope, command.workspaceId);
    return this.workspaces.removeMember(command.headers, command.workspaceId, command.userId);
  }
}
