import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { LlmService } from '@oppenheimer/backend-llm';
import { BOT_PROVIDERS, type UtilityModelSettingsDto } from '@oppenheimer/shared';
import type { TurnCredentialsPort } from '../../application/model-access/turn-credentials.port';
import { TURN_CREDENTIALS, UTILITY_MODEL_SETTINGS_REPOSITORY } from '../../bots.di-tokens';
import type { UtilityModelSettingsRepositoryPort } from '../../database/utility-model-settings.repository.port';
import { UtilityModelSettingsResponseMapper } from '../../dtos/utility-model-settings-response.mapper';
import { FindUtilityModelQuery } from './find-utility-model.query';

/**
 * The workspace's utility model, and what it can choose from now: the bot
 * providers it holds a credential for, and whether the server has a model of
 * its own. Rows and config only; no provider is called.
 */
@QueryHandler(FindUtilityModelQuery)
export class FindUtilityModelQueryHandler
  implements IQueryHandler<FindUtilityModelQuery, UtilityModelSettingsDto>
{
  constructor(
    @Inject(UTILITY_MODEL_SETTINGS_REPOSITORY)
    private readonly settings: UtilityModelSettingsRepositoryPort,
    @Inject(TURN_CREDENTIALS) private readonly credentials: TurnCredentialsPort,
    private readonly server: LlmService,
  ) {}

  async execute({ organizationId }: FindUtilityModelQuery): Promise<UtilityModelSettingsDto> {
    const [settings, held] = await Promise.all([
      this.settings.find(organizationId),
      Promise.all(BOT_PROVIDERS.map((provider) => this.credentials.has(organizationId, provider))),
    ]);
    return UtilityModelSettingsResponseMapper.toResponse(
      settings,
      held,
      this.server.isConfigured(),
    );
  }
}
