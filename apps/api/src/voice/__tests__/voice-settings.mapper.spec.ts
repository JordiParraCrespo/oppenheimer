import { describe, expect, it } from 'vitest';
import { VoiceSettingsMapper } from '../database/voice-settings.mapper';
import { VoiceSettingsOrmEntity } from '../database/voice-settings.orm-entity';

describe('VoiceSettingsMapper', () => {
  // What breaks this: a provider the API retired is asked for by name, and dictation fails instead of falling back.
  it('reads a provider the API no longer knows, and no row, as automatic', () => {
    const automatic = {
      transcriptionProvider: null,
      synthesisProvider: null,
      polishProvider: null,
    };
    const row = Object.assign(new VoiceSettingsOrmEntity(), {
      transcriptionProvider: 'retired',
      synthesisProvider: 'retired',
      polishProvider: 'retired',
    });
    expect(VoiceSettingsMapper.toSettings(row)).toMatchObject(automatic);
    expect(VoiceSettingsMapper.toSettings(null)).toMatchObject(automatic);
    expect(
      VoiceSettingsMapper.toSettings(Object.assign(row, { transcriptionProvider: 'groq' })),
    ).toMatchObject({ transcriptionProvider: 'groq' });
  });
});
