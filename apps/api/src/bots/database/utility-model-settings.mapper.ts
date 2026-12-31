import { UTILITY_MODEL_CHOICES, type UtilityModelSettings } from '@oppenheimer/shared';
import { oneOf } from '@oppenheimer/shared/json';
import type { UtilityModelSettingsOrmEntity } from './utility-model-settings.orm-entity';

/** A workspace's utility model: from its row. */
export class UtilityModelSettingsMapper {
  /** The row's choice; no row, or a provider the API no longer knows, is automatic. */
  static toSettings(record: UtilityModelSettingsOrmEntity | null): UtilityModelSettings {
    const provider = oneOf(UTILITY_MODEL_CHOICES, record?.provider);
    return { provider, model: provider === null ? null : (record?.model ?? null) };
  }
}
