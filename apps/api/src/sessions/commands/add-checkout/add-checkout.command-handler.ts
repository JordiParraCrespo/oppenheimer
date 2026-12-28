import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { MAX_SESSION_CHECKOUTS } from '@oppenheimer/shared';
import type { ProjectLookupPort } from '../../../projects/application/project-lookup.port';
import { PROJECT_LOOKUP } from '../../../projects/projects.di-tokens';
import { requireActiveProject } from '../../application/launch/require-active-project.policy';
import type { SessionDispatchPort } from '../../application/launch/session-dispatch.port';
import { SessionLaunchSpecFactory } from '../../application/launch/session-launch.factory';
import { SessionPlanFactory } from '../../application/launch/session-plan.factory';
import {
  SessionCheckoutAlreadyPresentError,
  SessionTooManyRepositoriesError,
} from '../../application/session-errors.factory';
import { SessionLoaderResolver } from '../../application/session-loader.resolver';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import type { SessionCommandResult } from '../../domain/session-command.types';
import { SESSION_EVENT_KINDS } from '../../domain/session-state.policy';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { SESSION_DISPATCH, WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import { AddCheckoutCommand } from './add-checkout.command';

/**
 * Adds a repository to a session that is already running.
 *
 * It exists because that is the shape Claude Code on the web already has, and
 * confining a second repository to the create screen would be a needless limit.
 * The new checkout takes the **same branch** as the session's others — the working
 * branch is the session's, always — and a directory name no checkout of this session
 * has ever used. One append: the row and its entry commit together, and what could
 * not be delivered to the host is a hint on the response.
 */
@CommandHandler(AddCheckoutCommand)
export class AddCheckoutCommandHandler
  implements ICommandHandler<AddCheckoutCommand, SessionCommandResult>
{
  constructor(
    private readonly loader: SessionLoaderResolver,
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    @Inject(PROJECT_LOOKUP)
    private readonly projects: ProjectLookupPort,
    @Inject(SESSION_DISPATCH)
    private readonly dispatch: SessionDispatchPort,
    private readonly plan: SessionPlanFactory,
    private readonly launches: SessionLaunchSpecFactory,
  ) {}

  async execute(command: AddCheckoutCommand): Promise<SessionCommandResult> {
    const session = await this.loader.requireLiveOnHost(command.scope, command.sessionId);
    // The partial unique on `(sessionId, githubRepoId) WHERE removedAt IS NULL`
    // says the same thing; saying it here is what turns a constraint violation
    // into a sentence about the repository the caller named.
    if (
      session.liveCheckouts.some(
        (checkout) => checkout.githubRepoId === String(command.input.githubRepoId),
      )
    ) {
      throw new SessionCheckoutAlreadyPresentError({
        detail: `Repository ${command.input.githubRepoId} is already checked out here`,
      });
    }

    // A running session keeps the repositories it was created with: the wire has
    // no frame that adds a worktree to a live session (`addCheckout` answers
    // NOT_SUPPORTED), so a second one recorded here would never reach the host.
    // Several repositories are chosen at create, up to `MAX_SESSION_CHECKOUTS`.
    if (session.liveCheckouts.length > 0) {
      throw new SessionTooManyRepositoriesError({
        detail: `Session ${session.slug} is running; pick every repository when the session is created (at most ${MAX_SESSION_CHECKOUTS})`,
      });
    }

    await requireActiveProject(this.projects, command.scope, session.projectId);

    const checkout = await this.plan.attachCheckout(command.scope, session, command.input);
    await this.sessions.insertCheckout(session, checkout, [
      {
        idempotencyKey: WorkSessionEntity.apiIdempotencyKey(
          command.id,
          SESSION_EVENT_KINDS.CHECKOUT_ADDED,
        ),
        source: 'api',
        kind: SESSION_EVENT_KINDS.CHECKOUT_ADDED,
        payload: {
          checkoutId: checkout.id,
          repositoryFullName: checkout.repositoryFullName,
          directoryName: checkout.directoryName,
        },
      },
    ]);
    const { hints } = await this.dispatch.addCheckout(
      session,
      checkout,
      await this.launches.build(session),
    );
    return { sessionId: session.id, hints };
  }
}
