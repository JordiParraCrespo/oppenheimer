import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  AutomationNotFoundError,
  AutomationVersionConflictError,
} from '../../application/automation-errors.factory';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import { PauseAutomationCommand } from './pause-automation.command';

/** Pause: triggers are ignored until it is resumed; Run now still works. */
@CommandHandler(PauseAutomationCommand)
export class PauseAutomationCommandHandler
  implements ICommandHandler<PauseAutomationCommand, AggregateID>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: PauseAutomationCommand): Promise<AggregateID> {
    const automation = requireFound(
      await this.automations.findOneById(command.scope, command.automationId),
      AutomationNotFoundError,
    );
    automation.pause('user', this.clock.now().toDate());
    if ((await this.automations.save(automation, automation.version)) === 'conflict') {
      throw new AutomationVersionConflictError();
    }
    return automation.id;
  }
}
