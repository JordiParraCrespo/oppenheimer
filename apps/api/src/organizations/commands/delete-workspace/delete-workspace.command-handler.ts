import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { CredentialReachPolicy } from '../../application/credential-reach.policy';
import type { WorkspaceAuthPort } from '../../infrastructure/workspace-auth.port';
import { WORKSPACE_AUTH } from '../../organizations.di-tokens';
import { DeleteWorkspaceCommand } from './delete-workspace.command';

@CommandHandler(DeleteWorkspaceCommand)
export class DeleteWorkspaceCommandHandler
  implements ICommandHandler<DeleteWorkspaceCommand, void>
{
  constructor(
    @Inject(WORKSPACE_AUTH)
    private readonly workspaces: WorkspaceAuthPort,
    private readonly reach: CredentialReachPolicy,
  ) {}

  async execute(command: DeleteWorkspaceCommand): Promise<void> {
    await this.reach.requireWorkspace(command.resourceScope, command.workspaceId);
    return this.workspaces.remove(command.headers, command.workspaceId);
  }
}
