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
import { DeleteAutomationCommand } from './delete-automation.command';

/** Delete: a tombstone. Its triggers stop now; past runs are kept and read “Deleted automation”. */
@CommandHandler(DeleteAutomationCommand)
export class DeleteAutomationCommandHandler
  implements ICommandHandler<DeleteAutomationCommand, AggregateID>
{
  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: DeleteAutomationCommand): Promise<AggregateID> {
    const automation = requireFound(
      await this.automations.findOneById(command.scope, command.automationId),
      AutomationNotFoundError,
    );
    automation.delete(this.clock.now().toDate());
    if ((await this.automations.save(automation, automation.version)) === 'conflict') {
      throw new AutomationVersionConflictError();
    }
    return automation.id;
  }
}
