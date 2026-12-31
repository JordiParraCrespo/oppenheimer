import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { CLOUD_PROVIDER_AGENT } from '@oppenheimer/shared';
import type { CloudRunsPort } from '../../../cloud-agents/application/cloud-runs.port';
import { CLOUD_RUNS } from '../../../cloud-agents/cloud-agents.di-tokens';
import { cloudLaunchOf, launchedRunOf } from '../../application/cloud/cloud-launch.factory';
import { throwIfRefused } from '../../application/launch/session-create-refusal.policy';
import { SessionPlanFactory } from '../../application/launch/session-plan.factory';
import { SessionNamingResolver } from '../../application/naming/session-naming.resolver';
import {
  SessionNoActiveOrganizationError,
  SessionNotFoundError,
} from '../../application/session-errors.factory';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import { cloudSessionIdOf } from '../../domain/cloud/cloud-session-id.policy';
import { mintSessionSlug } from '../../domain/naming/session-slug.policy';
import type { SessionCommandResult } from '../../domain/session-command.types';
import {
  cloudRequestEntries,
  cloudRunEntries,
  firstPromptKey,
} from '../../domain/session-log-entry.factory';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import { StartCloudSessionCommand } from './start-cloud-session.command';

/**
 * Starts a session in a vendor's cloud:
 * the vendor's agent on one repository, on the caller's own key, listed under
 * a project like any session.
 *
 * The vendor is asked **first**, under the session's id, and the row is
 * written only once it said yes: a refusal (no key, a repository it cannot
 * reach, a plan out of usage) is the caller's answer with nothing stored. The
 * row, its vendor half and its first entries — the request, the task, and
 * what the vendor said about the run it started — then commit together. A
 * retry with the same `Idempotency-Key` returns the session already there, and
 * the same request after a launch whose answer was lost asks for that agent again, so the
 * vendor never runs the task twice. A `recoverOnly` request looks that agent
 * up instead and can never start one.
 */
@CommandHandler(StartCloudSessionCommand)
export class StartCloudSessionCommandHandler
  implements ICommandHandler<StartCloudSessionCommand, SessionCommandResult>
{
  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    @Inject(CLOUD_RUNS)
    private readonly runs: CloudRunsPort,
    private readonly plan: SessionPlanFactory,
    private readonly naming: SessionNamingResolver,
    private readonly clock: Clock,
  ) {}

  async execute(command: StartCloudSessionCommand): Promise<SessionCommandResult> {
    const { scope, input } = command;
    if (!scope.organizationId) throw new SessionNoActiveOrganizationError();

    if (command.idempotencyKey) {
      const existing = await this.sessions.findOneByIdempotencyKey(scope, command.idempotencyKey);
      if (existing.isSome()) return { sessionId: existing.unwrap().id, hints: [] };
    }

    const project = await this.plan.resolveProject(scope, input);
    const source = await this.plan.cloudSourceOf(scope, input.checkout);
    const owner = { organizationId: scope.organizationId, userId: command.userId };
    const id = cloudSessionIdOf(
      owner,
      command.idempotencyKey,
      command.origin === 'automation' ? null : input,
    );
    const launch = cloudLaunchOf(id, input, source);
    const launched = command.recoverOnly
      ? await this.runs.find(owner, input.provider, id)
      : await this.runs.launch(owner, input.provider, launch);
    if (!launched) throw new SessionNotFoundError({ detail: 'The vendor has no such agent' });

    const now = this.clock.now().toDate();
    const agent = CLOUD_PROVIDER_AGENT[input.provider];
    const session = WorkSessionEntity.requestCloud({
      id,
      cloudRun: launchedRunOf(
        { id, organizationId: scope.organizationId },
        input,
        launched,
        source.repositoryUrl,
        now,
      ),
      organizationId: scope.organizationId,
      projectId: project.id,
      createdByUserId: command.userId,
      slug: mintSessionSlug(),
      agent,
      name: input.name,
      idempotencyKey: command.idempotencyKey,
      origin: command.origin,
      botId: command.botId,
    });

    const created = await this.sessions.createIfUnclaimed(session, [
      ...cloudRequestEntries({ commandId: command.id, userId: command.userId, agent, input }),
      ...cloudRunEntries(launched.run, now),
    ]);
    throwIfRefused(created, { projectSlug: project.slug, hostId: null });
    if (!created.created) return { sessionId: created.session.id, hints: [] };

    await this.naming.record(
      created.session,
      await this.naming.propose(created.session, input.prompt),
      firstPromptKey(command.id),
    );
    return { sessionId: created.session.id, hints: [] };
  }
}
