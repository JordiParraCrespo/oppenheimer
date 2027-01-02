import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@oppenheimer/shared';
import type { WorkspaceLookupPort } from '../../../organizations/application/workspace-lookup.port';
import { WORKSPACE_LOOKUP } from '../../../organizations/organizations.di-tokens';
import type { AccountHoldPort } from '../../../users/application/account-erasure.port';
import type { GithubInstallationRepositoryPort } from '../../database/github-installation.repository.port';
import { GITHUB_INSTALLATION_REPOSITORY } from '../../github.di-tokens';

/** An installation keeps who connected it, disconnected or not, and stays in a workspace that outlives them. */
@Injectable()
export class InstallationAccountHold implements AccountHoldPort {
  constructor(
    @Inject(WORKSPACE_LOOKUP)
    private readonly workspaces: WorkspaceLookupPort,
    @Inject(GITHUB_INSTALLATION_REPOSITORY)
    private readonly installations: GithubInstallationRepositoryPort,
  ) {}

  async holdsAccount(userId: UserId): Promise<boolean> {
    return this.installations.namesUserOutside(userId, await this.workspaces.ownedOnlyBy(userId));
  }
}
