import { Inject, Injectable, Logger } from '@nestjs/common';
import { type BotEngine, engineLlm } from '@oppenheimer/backend-agents';
import { LlmService } from '@oppenheimer/backend-llm';
import { BOT_PROVIDER_CATALOG, botDefaultModel, UTILITY_MODEL_OFF } from '@oppenheimer/shared';
import {
  TURN_CREDENTIALS,
  UTILITY_ENGINE,
  UTILITY_MODEL_SETTINGS_REPOSITORY,
} from '../bots.di-tokens';
import type { UtilityModelSettingsRepositoryPort } from '../database/utility-model-settings.repository.port';
import type { TurnCredentialsPort } from './turn-credentials.port';
import type { UtilityLlm, UtilityLlmPort } from './utility-llm.port';

/**
 * The workspace's choice (Settings → Model providers, Utility), resolved:
 *
 * - `off` is no model;
 * - a bot provider is that provider's credential, through `TURN_CREDENTIALS`,
 *   on a bot engine at the chosen model (or the provider's default) with low
 *   effort: a title is not reasoning;
 * - automatic, or a chosen provider whose credential is gone or will not
 *   open, is the server's own model (`LLM_*`) when it has one.
 *
 * A choice that cannot be read is no model, never the server's: a workspace
 * that chose `off` must not have its prompts sent because a row read failed.
 */
@Injectable()
export class UtilityLlmResolver implements UtilityLlmPort {
  private readonly logger = new Logger(UtilityLlmResolver.name);

  constructor(
    @Inject(UTILITY_MODEL_SETTINGS_REPOSITORY)
    private readonly settings: UtilityModelSettingsRepositoryPort,
    @Inject(TURN_CREDENTIALS) private readonly credentials: TurnCredentialsPort,
    @Inject(UTILITY_ENGINE) private readonly engine: BotEngine,
    private readonly server: LlmService,
  ) {}

  async for(organizationId: string, now: Date): Promise<UtilityLlm | null> {
    let choice: Awaited<ReturnType<UtilityModelSettingsRepositoryPort['find']>>;
    try {
      choice = await this.settings.find(organizationId);
    } catch (error) {
      this.logger.warn({
        message: 'No utility model: the workspace’s choice could not be read',
        organizationId,
        reason: (error as Error).message,
      });
      return null;
    }
    const { provider, model } = choice;
    if (provider === UTILITY_MODEL_OFF) return null;
    if (provider !== null) {
      try {
        if (await this.credentials.has(organizationId, provider)) {
          const credential = await this.credentials.forTurn(organizationId, provider, now);
          const listed = BOT_PROVIDER_CATALOG[provider].models.some((row) => row.id === model);
          const chosen = model && listed ? model : botDefaultModel(provider).id;
          return {
            llm: engineLlm(this.engine, {
              provider,
              apiKey: credential.apiKey,
              accountId: credential.accountId,
              model: chosen,
              effort: 'low',
            }),
            model: chosen,
            sampling: false,
          };
        }
      } catch {
        // A credential that will not open falls back below, like one that is not there.
      }
    }
    return this.server.isConfigured() ? { llm: this.server, sampling: true } : null;
  }
}
