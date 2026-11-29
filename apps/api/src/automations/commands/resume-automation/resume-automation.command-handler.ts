import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { AutomationPlanFactory } from '../../application/automation-plan.factory';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import { AutomationErrors } from '../../domain/automations.errors';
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
  ) {}

  async execute(command: ResumeAutomationCommand): Promise<AggregateID> {
    const automation = requireFound(
      await this.automations.findOneById(command.scope, command.automationId),
      AutomationErrors.NOT_FOUND,
    );
    const now = new Date();
    // A routine watching Slack channels is asked again, and moved to its bot's app as it is now.
    await this.plan.rebindSlackOnResume(command.scope, automation, now);
    automation.resume(now);
    if ((await this.automations.save(automation, automation.version)) === 'conflict') {
      throw new AppError(AutomationErrors.VERSION_CONFLICT);
    }
    return automation.id;
  }
}
