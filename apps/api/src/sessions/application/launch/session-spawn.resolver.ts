import { Inject, Injectable } from '@nestjs/common';
import { CommandBus, type ICommand } from '@nestjs/cqrs';
import { SCOPE_RESOLVER, type ScopeResolverPort } from '@oppenheimer/backend-authz';
import {
  type CreateSessionDto,
  createSessionSchema,
  type HostId,
  type SessionId,
} from '@oppenheimer/shared';
import type { SessionSpawnMessage } from '@oppenheimer/shared/protocol';
import type { WorkspaceLookupPort } from '../../../organizations/application/workspace-lookup.port';
import { WORKSPACE_LOOKUP } from '../../../organizations/organizations.di-tokens';
import { CreateSessionCommand } from '../../commands/create-session/create-session.command';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import {
  isAtChildDepthLimit,
  isAtRunningChildrenLimit,
  spawnParentRefusal,
} from '../../domain/launch/session-spawn.policy';
import type { SessionCommandResult } from '../../domain/session-command.types';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import {
  SessionAlreadyResolvedError,
  SessionCheckoutNotFoundError,
  SessionChildTooDeepError,
  SessionNotFoundError,
  SessionParentNotRunningError,
  SessionTooManyChildrenError,
} from '../session-errors.factory';
import type { SessionSpawnPort } from './session-spawn.port';

/**
 * A child is a session like any other, made through `CreateSessionCommand`
 * as the parent's owner, in the parent's project and on the parent's host,
 * so the console lists it from its first moment and every rule a create
 * holds (a paired host, a live project, the checkouts' installation) holds
 * for it too. Before that, what only a child needs:
 *
 * - the parent runs on **the asking host**: the host's link is the proof,
 *   so a host can never hang a child under someone else's session;
 * - the parent is running, its owner still in the workspace;
 * - the tree is shallower than `SESSION_CHILD_MAX_DEPTH`, and the parent
 *   runs fewer than `SESSION_CHILD_MAX_RUNNING` children. That count, read
 *   here, refuses early; the insert holds the cap under a lock on the parent
 *   (`createIfUnclaimed`), so spawns that race past it on any API process
 *   still get one child each until the cap and a refusal after.
 *
 * A worktree child is a checkout of one of the parent's repositories, cut
 * from the commit it names (the parent's HEAD, which the host's store holds)
 * or else from the base it names or the parent's own: the installation is the
 * parent's checkout's, so a host cannot name a repository the parent was
 * never given. The child takes the parent's permission level, and its model
 * and effort when it runs the same agent, so a parent the person let work
 * unattended does not start children that stop at every ask.
 *
 * The request id is the create's idempotency key: a spawn the runner sends
 * again after a lost answer gets the same child.
 */
@Injectable()
export class SessionSpawnResolver implements SessionSpawnPort {
  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    @Inject(SCOPE_RESOLVER)
    private readonly scopes: ScopeResolverPort,
    @Inject(WORKSPACE_LOOKUP)
    private readonly workspaces: WorkspaceLookupPort,
    private readonly commandBus: CommandBus,
  ) {}

  async spawn(hostId: HostId, ask: SessionSpawnMessage): Promise<{ sessionId: SessionId }> {
    const found = await this.sessions.findOneByIdForMachine(ask.parentSessionId);
    const parent = found.isSome() ? found.unwrap() : null;
    if (!parent || parent.hostId !== hostId) throw new SessionNotFoundError();
    const refusal = spawnParentRefusal(parent);
    if (refusal === 'resolved') throw new SessionAlreadyResolvedError();
    if (refusal === 'not-running') throw new SessionParentNotRunningError();

    const userId = parent.createdByUserId;
    const [depth, running, isMember] = await Promise.all([
      this.depthOf(parent),
      this.sessions.countRunningChildrenForMachine(parent.id),
      this.workspaces.isMember(parent.organizationId, userId),
    ]);
    if (isAtChildDepthLimit(depth)) throw new SessionChildTooDeepError();
    if (isAtRunningChildrenLimit(running)) throw new SessionTooManyChildrenError();
    if (!isMember) {
      throw new SessionParentNotRunningError({
        detail: 'the parent’s owner left the workspace',
      });
    }
    const scope = await this.scopes.resolve({
      userId,
      organizationId: parent.organizationId,
      isPlatformAdmin: false,
      hasFullAccess: false,
    });

    const result = await this.commandBus.execute<ICommand, SessionCommandResult>(
      new CreateSessionCommand({
        scope,
        userId,
        input: this.inputFor(parent, hostId, ask),
        idempotencyKey: `spawn:${ask.requestId}`,
        origin: 'person',
        ...(ask.startCommit ? { startCommit: ask.startCommit } : {}),
        child: {
          parentSessionId: parent.id,
          outliveParent: ask.outliveParent,
          quiet: ask.quiet,
          keep: ask.keep,
        },
      }),
    );
    return { sessionId: result.sessionId };
  }

  /** The parent's level: 1 for a session nobody's agent started. */
  private async depthOf(parent: WorkSessionEntity): Promise<number> {
    let depth = 1;
    let next = parent.parentSessionId;
    // Bounded by the cap, so a cycle no write can make still ends.
    while (next && !isAtChildDepthLimit(depth)) {
      const above = await this.sessions.findOneByIdForMachine(next);
      if (above.isNone()) break;
      depth += 1;
      next = above.unwrap().parentSessionId;
    }
    return depth;
  }

  private inputFor(
    parent: WorkSessionEntity,
    hostId: HostId,
    ask: SessionSpawnMessage,
  ): CreateSessionDto {
    const { model, permission, effort } = parent.launch;
    const sameAgent = parent.agent === ask.agent;
    const launch = {
      ...(permission ? { permission } : {}),
      ...(sameAgent && model ? { model } : {}),
      ...(sameAgent && effort ? { effort } : {}),
    };
    const place =
      ask.githubRepoId === undefined
        ? { folder: ask.folder }
        : { checkouts: [this.checkoutFor(parent, ask.githubRepoId, ask.baseBranch)] };
    return createSessionSchema.parse({
      hostId,
      agent: ask.agent,
      projectId: parent.projectId,
      prompt: ask.prompt,
      ...(ask.name ? { name: ask.name } : {}),
      ...(Object.keys(launch).length > 0 ? { launch } : {}),
      ...place,
    });
  }

  private checkoutFor(parent: WorkSessionEntity, githubRepoId: number, baseBranch?: string) {
    const checkout = parent.liveCheckouts.find((c) => c.githubRepoId === String(githubRepoId));
    if (!checkout) {
      throw new SessionCheckoutNotFoundError({
        detail: 'a child checks out one of its parent’s repositories',
      });
    }
    return {
      installationId: checkout.installationId,
      githubRepoId,
      baseBranch: baseBranch ?? checkout.baseBranch,
    };
  }
}
