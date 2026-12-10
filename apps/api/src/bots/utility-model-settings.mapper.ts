import {
  BOT_PROVIDERS,
  UTILITY_MODEL_CHOICES,
  type UtilityModelChoice,
  type UtilityModelSettings,
  type UtilityModelSettingsDto,
} from '@oppenheimer/shared';
import type { UtilityModelSettingsOrmEntity } from './database/utility-model-settings.orm-entity';

/** A workspace's utility model: from its row, and as the console reads it. */
export class UtilityModelSettingsMapper {
  /** The row's choice; no row, or a provider the API no longer knows, is automatic. */
  static toSettings(record: UtilityModelSettingsOrmEntity | null): UtilityModelSettings {
    const stored = record?.provider ?? null;
    const provider = (UTILITY_MODEL_CHOICES as readonly string[]).includes(stored ?? '')
      ? (stored as UtilityModelChoice)
      : null;
    return { provider, model: provider === null ? null : (record?.model ?? null) };
  }

  /**
   * The choice, and what the workspace can choose from. `held` is whether it
   * holds a credential for each bot provider, in `BOT_PROVIDERS` order.
   */
  static toResponse(
    settings: UtilityModelSettings,
    held: readonly boolean[],
    server: boolean,
  ): UtilityModelSettingsDto {
    return {
      ...settings,
      available: BOT_PROVIDERS.filter((_, index) => held[index]),
      server,
    };
  }
}
