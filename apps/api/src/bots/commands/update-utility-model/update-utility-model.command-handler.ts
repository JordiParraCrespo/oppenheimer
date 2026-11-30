import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { UTILITY_MODEL_SETTINGS_REPOSITORY } from '../../bots.di-tokens';
import type { UtilityModelSettingsRepositoryPort } from '../../database/utility-model-settings.repository.port';
import { UpdateUtilityModelCommand } from './update-utility-model.command';

/**
 * Settings → Model providers, Utility: the workspace's choice, replaced
 * whole. A provider it has no credential for yet is taken: nothing is sent
 * anywhere until the credential is there, never to the server's model
 * (`UtilityLlmResolver`). The schema has already held
 * the model to its provider's catalog.
 */
@CommandHandler(UpdateUtilityModelCommand)
export class UpdateUtilityModelCommandHandler
  implements ICommandHandler<UpdateUtilityModelCommand, void>
{
  constructor(
    @Inject(UTILITY_MODEL_SETTINGS_REPOSITORY)
    private readonly settings: UtilityModelSettingsRepositoryPort,
  ) {}

  async execute({ organizationId, settings }: UpdateUtilityModelCommand): Promise<void> {
    await this.settings.put(organizationId, settings);
  }
}
