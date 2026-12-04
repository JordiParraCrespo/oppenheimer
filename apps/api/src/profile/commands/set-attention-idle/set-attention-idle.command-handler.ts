import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { UserSettingsRepositoryPort } from '../../database/user-settings.repository.port';
import { UserSettingsEntity } from '../../domain/user-settings.entity';
import { USER_SETTINGS_REPOSITORY } from '../../profile.di-tokens';
import { SetAttentionIdleCommand } from './set-attention-idle.command';

/** Saves the idle threshold on the account's settings, making the row when there is none. */
@CommandHandler(SetAttentionIdleCommand)
export class SetAttentionIdleCommandHandler
  implements ICommandHandler<SetAttentionIdleCommand, AggregateID>
{
  constructor(
    @Inject(USER_SETTINGS_REPOSITORY)
    private readonly settingsRepository: UserSettingsRepositoryPort,
  ) {}

  async execute(command: SetAttentionIdleCommand): Promise<AggregateID> {
    const found = await this.settingsRepository.findOneById(command.userId);
    const settings = found.unwrapOr(UserSettingsEntity.createDefault(command.userId));
    settings.setAttentionIdleSeconds(command.seconds);
    await this.settingsRepository.save(settings);
    return settings.id;
  }
}
