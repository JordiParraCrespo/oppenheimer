import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { UserSettingsRepositoryPort } from '../../database/user-settings.repository.port';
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
    private readonly clock: Clock,
  ) {}

  async execute(command: SetAttentionIdleCommand): Promise<AggregateID> {
    const edited = await this.settingsRepository.edit(command.userId, (settings) =>
      settings.setAttentionIdleSeconds(command.seconds, this.clock.now().toDate()),
    );
    return edited.id;
  }
}
