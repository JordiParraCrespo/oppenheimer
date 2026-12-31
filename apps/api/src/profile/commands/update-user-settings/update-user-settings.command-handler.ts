import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { UserSettingsRepositoryPort } from '../../database/user-settings.repository.port';
import { USER_SETTINGS_REPOSITORY } from '../../profile.di-tokens';
import { UpdateUserSettingsCommand } from './update-user-settings.command';

/**
 * Starting from the defaults when no row exists — rather than failing — is what
 * lets sign-up skip provisioning a settings row for every account that may
 * never touch the settings pane.
 */
@CommandHandler(UpdateUserSettingsCommand)
export class UpdateUserSettingsCommandHandler
  implements ICommandHandler<UpdateUserSettingsCommand, AggregateID>
{
  constructor(
    @Inject(USER_SETTINGS_REPOSITORY)
    private readonly settingsRepository: UserSettingsRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateUserSettingsCommand): Promise<AggregateID> {
    const edited = await this.settingsRepository.edit(command.userId, (settings) =>
      settings.update(
        {
          theme: command.theme,
          locale: command.locale,
          density: command.density,
          weeklyDigest: command.weeklyDigest,
          productUpdates: command.productUpdates,
        },
        this.clock.now().toDate(),
      ),
    );
    return edited.id;
  }
}
