import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { UserSettingsRepositoryPort } from '../../database/user-settings.repository.port';
import { USER_SETTINGS_REPOSITORY } from '../../profile.di-tokens';
import { SetClaudeRemoteControlCommand } from './set-claude-remote-control.command';

/**
 * Saves the switch and, in the same transaction, the change the hosts
 * module sends to every host of the account (the outbox). A save that
 * changes nothing raises nothing, so no host is asked twice.
 */
@CommandHandler(SetClaudeRemoteControlCommand)
export class SetClaudeRemoteControlCommandHandler
  implements ICommandHandler<SetClaudeRemoteControlCommand, AggregateID>
{
  constructor(
    @Inject(USER_SETTINGS_REPOSITORY)
    private readonly settingsRepository: UserSettingsRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: SetClaudeRemoteControlCommand): Promise<AggregateID> {
    const edited = await this.settingsRepository.edit(command.userId, (settings) =>
      settings.setClaudeRemoteControl(command.enabled, this.clock.now().toDate()),
    );
    return edited.id;
  }
}
