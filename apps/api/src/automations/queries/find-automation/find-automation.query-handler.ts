import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock, Duration, requireFound } from '@oppenheimer/backend-core';
import { RUN_HISTORY_DAYS } from '@oppenheimer/shared/automations';
import { AutomationNotFoundError } from '../../application/automation-errors.factory';
import { sessionTargetOf } from '../../application/session-target.policy';
import { AUTOMATION_REPOSITORY, AUTOMATION_RUN_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import type { AutomationRunRepositoryPort } from '../../database/automation-run.repository.port';
import type { AutomationDetail } from '../../domain/automation-read.types';
import { FindAutomationQuery } from './find-automation.query';

@QueryHandler(FindAutomationQuery)
export class FindAutomationQueryHandler
  implements IQueryHandler<FindAutomationQuery, AutomationDetail>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(AUTOMATION_RUN_REPOSITORY)
    private readonly runs: AutomationRunRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(query: FindAutomationQuery): Promise<AutomationDetail> {
    const automation = requireFound(
      await this.automations.findOneById(query.scope, query.automationId),
      AutomationNotFoundError,
    );
    // The console's automation is a session's; a bot routine is read through its bot.
    sessionTargetOf(automation);
    const digests = await this.runs.digests(
      query.scope,
      [automation.id],
      this.clock.now().subtract(Duration.days(RUN_HISTORY_DAYS)).toDate(),
    );
    return { automation, digest: digests.get(automation.id) };
  }
}
