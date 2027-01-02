import { describe, expect, it } from 'vitest';
import { UtilityModelSettingsMapper } from '../database/utility-model-settings.mapper';
import { UtilityModelSettingsOrmEntity } from '../database/utility-model-settings.orm-entity';

describe('UtilityModelSettingsMapper', () => {
  // What breaks this: a provider the API retired stays the choice, and names and summaries fail.
  it('reads a provider the API no longer knows, and no row, as automatic', () => {
    const automatic = { provider: null, model: null };
    const row = Object.assign(new UtilityModelSettingsOrmEntity(), {
      provider: 'retired',
      model: 'm-1',
    });
    expect(UtilityModelSettingsMapper.toSettings(row)).toEqual(automatic);
    expect(UtilityModelSettingsMapper.toSettings(null)).toEqual(automatic);
    expect(UtilityModelSettingsMapper.toSettings(Object.assign(row, { provider: 'glm' }))).toEqual({
      provider: 'glm',
      model: 'm-1',
    });
  });
});
