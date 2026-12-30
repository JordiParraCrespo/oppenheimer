import {
  UTILITY_MODEL_CHOICES,
  type UtilityModelChoice,
  type UtilityModelSettings,
} from '@oppenheimer/shared';
import type { UtilityModelSettingsOrmEntity } from './utility-model-settings.orm-entity';

/** A workspace's utility model: from its row. */
export class UtilityModelSettingsMapper {
  /** The row's choice; no row, or a provider the API no longer knows, is automatic. */
  static toSettings(record: UtilityModelSettingsOrmEntity | null): UtilityModelSettings {
    const stored = record?.provider ?? null;
    const provider = (UTILITY_MODEL_CHOICES as readonly string[]).includes(stored ?? '')
      ? (stored as UtilityModelChoice)
      : null;
    return { provider, model: provider === null ? null : (record?.model ?? null) };
  }
}
