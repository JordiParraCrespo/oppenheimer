import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { emptyScope } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import { userIdSchema } from '@oppenheimer/shared';
import type { ProjectLookupPort } from '../../../projects/application/project-lookup.port';
import { ProjectArchivedDomainEvent } from '../../../projects/domain/events/project-archived.domain-event';
import { PROJECT_LOOKUP } from '../../../projects/projects.di-tokens';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';

/** Every member of a workspace sees its projects, so the scope names no account: this id is none's. */
const NOBODY = userIdSchema.parse('00000000-0000-0000-0000-000000000000');

/**
 * Retiring a project pauses the automations set up for it: nothing new is
 * listed under it, so they would otherwise fire, fail at dispatch and be
 * paused one by one on their next trigger. Idempotent — an automation already
 * paused keeps its reason. One that cannot be saved does not hold back the rest; its
 * failure is thrown after them, and the next delivery reads it again.
 *
 * A project can be restored, and a delivery can come minutes after the archive: one
 * that finds the project active again pauses nothing, or it would undo a resume.
 */
@Injectable()
export class ProjectArchivedPausesAutomationsDomainEventHandler {
  private readonly logger = new Logger(ProjectArchivedPausesAutomationsDomainEventHandler.name);

  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(PROJECT_LOOKUP)
    private readonly projects: ProjectLookupPort,
    private readonly clock: Clock,
  ) {}

  @OnEvent(ProjectArchivedDomainEvent.name, { suppressErrors: false })
  async handle(
    event: Pick<ProjectArchivedDomainEvent, 'aggregateId' | 'organizationId'>,
  ): Promise<void> {
    const scope = emptyScope(NOBODY, event.organizationId);
    if ((await this.projects.findOneById(scope, event.aggregateId)).isSome()) return;
    const now = this.clock.now().toDate();
    const affected = await this.automations.findLiveInProjectForSystem(
      event.organizationId,
      event.aggregateId,
    );
    let paused = 0;
    const failures: unknown[] = [];
    for (const automation of affected) {
      if (automation.isPaused) continue;
      automation.pause('project_archived', now);
      try {
        await this.automations.saveForSystem(automation);
        paused += 1;
      } catch (error) {
        failures.push(error);
      }
    }
    if (paused > 0) {
      this.logger.log({
        message: 'paused the automations of a retired project',
        projectId: event.aggregateId,
        paused,
      });
    }
    if (failures.length > 0) throw failures[0];
  }
}
