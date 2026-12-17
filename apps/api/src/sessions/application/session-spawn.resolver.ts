import { Inject, Injectable } from '@nestjs/common';
import { CommandBus, type ICommand } from '@nestjs/cqrs';
import { SCOPE_RESOLVER, type ScopeResolverPort } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import {
  type CreateSessionDto,
  createSessionSchema,
  SESSION_CHILD_MAX_DEPTH,
  SESSION_CHILD_MAX_RUNNING,
} from '@oppenheimer/shared';
import type { SessionSpawnMessage } from '@oppenheimer/shared/protocol';
import type { WorkspaceLookupPort } from '../../organizations/application/workspace-lookup.port';
import { WORKSPACE_LOOKUP } from '../../organizations/organizations.di-tokens';
import { CreateSessionCommand } from '../commands/create-session/create-session.command';
import type { WorkSessionRepositoryPort } from '../database/work-session.repository.port';
import type { SessionCommandResult } from '../domain/session-command.types';
import { SessionErrors } from '../domain/sessions.errors';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import { WORK_SESSION_REPOSITORY } from '../sessions.di-tokens';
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
 *   runs fewer than `SESSION_CHILD_MAX_RUNNING` children.
 *
 * A worktree child is a checkout of one of the parent's repositories, cut
 * from the base it names or the parent's own: the installation is the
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

  /** Each parent's spawn in flight: the next one waits for it. */
  private readonly inFlight = new Map<string, Promise<unknown>>();

  /**
   * One spawn at a time per parent, so the running-children count a spawn
   * reads includes the child the one before it made. A parent's spawns all
   * come over its host's one link, which this API instance holds.
   */
  spawn(hostId: string, ask: SessionSpawnMessage): Promise<{ sessionId: string }> {
    const key = ask.parentSessionId;
    const before = this.inFlight.get(key) ?? Promise.resolve();
    const run = before.catch(() => undefined).then(() => this.spawnNow(hostId, ask));
    this.inFlight.set(key, run);
    const release = () => {
      if (this.inFlight.get(key) === run) this.inFlight.delete(key);
    };
    run.then(release, release);
    return run;
  }

  private async spawnNow(hostId: string, ask: SessionSpawnMessage): Promise<{ sessionId: string }> {
    const found = await this.sessions.findOneByIdForMachine(ask.parentSessionId);
    const parent = found.isSome() ? found.unwrap() : null;
    if (!parent || parent.hostId !== hostId) throw new AppError(SessionErrors.NOT_FOUND);
    if (parent.state === 'resolved') throw new AppError(SessionErrors.ALREADY_RESOLVED);
    if (parent.state !== 'open' || parent.stoppedAt !== null) {
      throw new AppError(SessionErrors.PARENT_NOT_RUNNING);
    }
    if ((await this.depthOf(parent)) >= SESSION_CHILD_MAX_DEPTH) {
      throw new AppError(SessionErrors.CHILD_TOO_DEEP);
    }
    if (
      (await this.sessions.countRunningChildrenForMachine(parent.id)) >= SESSION_CHILD_MAX_RUNNING
    ) {
      throw new AppError(SessionErrors.TOO_MANY_CHILDREN);
    }

    const userId = parent.createdByUserId;
    if (!(await this.workspaces.isMember(parent.organizationId, userId))) {
      throw new AppError(SessionErrors.PARENT_NOT_RUNNING, {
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
    while (next && depth < SESSION_CHILD_MAX_DEPTH) {
      const above = await this.sessions.findOneByIdForMachine(next);
      if (above.isNone()) break;
      depth += 1;
      next = above.unwrap().parentSessionId;
    }
    return depth;
  }

  private inputFor(
    parent: WorkSessionEntity,
    hostId: string,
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
      throw new AppError(SessionErrors.CHECKOUT_NOT_FOUND, {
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
