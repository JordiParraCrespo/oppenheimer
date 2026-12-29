import {
  BOT_PROVIDERS,
  type UtilityModelSettings,
  type UtilityModelSettingsDto,
} from '@oppenheimer/shared';

export class UtilityModelSettingsResponseMapper {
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
