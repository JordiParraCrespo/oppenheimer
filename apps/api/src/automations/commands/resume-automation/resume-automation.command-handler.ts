import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  AutomationNotFoundError,
  AutomationVersionConflictError,
} from '../../application/automation-errors.factory';
import { AutomationPlanFactory } from '../../application/automation-plan.factory';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import { ResumeAutomationCommand } from './resume-automation.command';

/**
 * Resume: triggers listen again, and every schedule's next slot is computed
 * from now. A routine on Slack channels resumes only while its bot's app can
 * read them (`AUTOMATIONS_016` otherwise), and on that app.
 */
@CommandHandler(ResumeAutomationCommand)
export class ResumeAutomationCommandHandler
  implements ICommandHandler<ResumeAutomationCommand, AggregateID>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly plan: AutomationPlanFactory,
    private readonly clock: Clock,
  ) {}

  async execute(command: ResumeAutomationCommand): Promise<AggregateID> {
    const automation = requireFound(
      await this.automations.findOneById(command.scope, command.automationId),
      AutomationNotFoundError,
    );
    const now = this.clock.now().toDate();
    // A routine watching Slack channels is asked again, and moved to its bot's app as it is now.
    await this.plan.rebindSlackOnResume(command.scope, automation, now);
    automation.resume(now);
    if ((await this.automations.save(automation, automation.version)) === 'conflict') {
      throw new AutomationVersionConflictError();
    }
    return automation.id;
  }
}
