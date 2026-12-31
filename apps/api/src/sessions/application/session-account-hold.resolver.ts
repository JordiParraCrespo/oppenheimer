import { Inject, Injectable } from '@nestjs/common';
import type { UserId } from '@oppenheimer/shared';
import type { WorkspaceLookupPort } from '../../organizations/application/workspace-lookup.port';
import { WORKSPACE_LOOKUP } from '../../organizations/organizations.di-tokens';
import type { AccountHoldPort } from '../../users/application/account-erasure.port';
import type { WorkSessionRepositoryPort } from '../database/work-session.repository.port';
import { WORK_SESSION_REPOSITORY } from '../sessions.di-tokens';

/** A session keeps who started it and the host it ran on, and stays in a workspace that outlives them. */
@Injectable()
export class SessionAccountHold implements AccountHoldPort {
  constructor(
    @Inject(WORKSPACE_LOOKUP)
    private readonly workspaces: WorkspaceLookupPort,
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
  ) {}

  async holdsAccount(userId: UserId): Promise<boolean> {
    return this.sessions.namesUserOutside(userId, await this.workspaces.ownedOnlyBy(userId));
  }
}
