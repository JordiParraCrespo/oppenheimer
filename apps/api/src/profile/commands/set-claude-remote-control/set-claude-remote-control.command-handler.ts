import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { UserSettingsRepositoryPort } from '../../database/user-settings.repository.port';
import { UserSettingsEntity } from '../../domain/user-settings.entity';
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
  ) {}

  async execute(command: SetClaudeRemoteControlCommand): Promise<AggregateID> {
    const found = await this.settingsRepository.findOneById(command.userId);
    const settings = found.unwrapOr(UserSettingsEntity.createDefault(command.userId));
    settings.setClaudeRemoteControl(command.enabled);
    await this.settingsRepository.save(settings);
    return settings.id;
  }
}
