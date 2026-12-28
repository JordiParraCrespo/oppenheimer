import { Inject, Injectable } from '@nestjs/common';
import type { WorkspaceLookupPort } from '../../../organizations/application/workspace-lookup.port';
import { WORKSPACE_LOOKUP } from '../../../organizations/organizations.di-tokens';
import type { UserLookupPort } from '../../../users/application/user-lookup.port';
import { USER_LOOKUP } from '../../../users/user.di-tokens';
import { sessionBranchName } from '../../domain/checkouts/session-layout.policy';
import { sessionGitAuthor } from '../../domain/launch/session-git-author.policy';
import type { SessionLaunchFile } from '../../domain/launch/session-launch-file.types';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { CloudTaskFactory } from '../cloud/cloud-task.factory';
import type { SessionLaunchSpec } from './session-dispatch.port';
import { SessionLaunchCredentials } from './session-launch-credentials.resolver';

/**
 * Builds what the host is told to make, from the session and the one name it
 * cannot read off it: the workspace's slug, asked of `organizations/` through its
 * port. One place, so every command that dispatches a launch — create, restart,
 * add a checkout, the hello reconciliation — names the same directories. No
 * project name travels (see `sessionCreateSchema`), and no account: the runner
 * learnt that when it was paired. Who the session's commits are by does: its
 * creator, read through the users module's repository port.
 *
 * A cloud session's files are not sent as `images`: its host only starts it,
 * so the task carries a fresh link to each instead, minted on every launch so
 * a create sent again after a reconnect never names an expired one.
 */
@Injectable()
export class SessionLaunchSpecFactory {
  constructor(
    @Inject(WORKSPACE_LOOKUP)
    private readonly workspaces: WorkspaceLookupPort,
    private readonly credentials: SessionLaunchCredentials,
    private readonly tasks: CloudTaskFactory,
    @Inject(USER_LOOKUP)
    private readonly users: UserLookupPort,
  ) {}

  async build(
    session: WorkSessionEntity,
    extra: { prompt?: string; images?: SessionLaunchFile[] } = {},
  ): Promise<SessionLaunchSpec> {
    const organizationSlug = await this.workspaces.slugOf(session.organizationId);
    // The session row was written in this workspace; a missing slug is a broken
    // invariant, not a request error.
    if (!organizationSlug) throw new Error(`workspace ${session.organizationId} has no slug`);
    const task = await this.tasks.forLaunch(session, extra);
    const creator = await this.users.findOneById(session.createdByUserId);
    const gitAuthor = creator.isSome() ? sessionGitAuthor(creator.unwrap()) : undefined;
    return {
      organizationSlug,
      workspaceId: session.organizationId,
      ...(session.place !== 'folder'
        ? { branch: session.branch ?? sessionBranchName(session.slug) }
        : {}),
      ...(task.prompt ? { prompt: task.prompt } : {}),
      ...(task.images?.length ? { images: task.images } : {}),
      ...(gitAuthor ? { gitAuthor } : {}),
      ...(await this.credentials.for(session)),
    };
  }
}
