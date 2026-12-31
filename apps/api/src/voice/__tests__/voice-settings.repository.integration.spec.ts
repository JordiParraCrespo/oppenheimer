import { newId } from '@oppenheimer/backend-ddd';
import {
  DEFAULT_VOICE_SETTINGS,
  type OrganizationId,
  type VoiceSettings,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { createTestDatabase } from '../../__tests__/integration-services';
import { VoiceSettingsOrmEntity } from '../database/voice-settings.orm-entity';
import { VoiceSettingsRepository } from '../database/voice-settings.repository';

/**
 * A workspace's voice choices on the migrated table. A save writes the choices sent:
 * what breaks this is a choice set back to automatic keeping its old value, a save
 * undoing another made at once, or one workspace's choices reaching another. Synthetic data.
 */
describe('VoiceSettingsRepository (integration)', () => {
  let dataSource: DataSource;
  let settings: VoiceSettingsRepository;

  const chosen: VoiceSettings = {
    transcriptionProvider: 'groq',
    transcriptionModel: 'whisper-large-v3',
    synthesisProvider: 'openai',
    synthesisModel: 'gpt-4o-mini-tts',
    synthesisVoice: 'alloy',
    polishProvider: 'off',
    polishModel: null,
  };

  async function workspace(): Promise<OrganizationId> {
    const id = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [id, `acme-${id}`],
    );
    return id;
  }

  beforeAll(async () => {
    const db = await createTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [VoiceSettingsOrmEntity],
    });
    await dataSource.initialize();
    settings = new VoiceSettingsRepository(dataSource.getRepository(VoiceSettingsOrmEntity));
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('answers every choice automatic until the workspace saves one, and another saving changes nothing', async () => {
    const [mine, theirs] = [await workspace(), await workspace()];
    await settings.put(testId(theirs), chosen);

    expect(await settings.find(testId(mine))).toEqual(DEFAULT_VOICE_SETTINGS);
    expect(await settings.find(theirs)).toEqual(chosen);
  });

  it('keeps both of two choices saved at once', async () => {
    const mine = await workspace();
    await settings.put(mine, chosen);
    await Promise.all([
      settings.put(mine, { transcriptionProvider: 'openai', transcriptionModel: null }),
      settings.put(mine, { polishProvider: null, polishModel: null }),
    ]);

    expect(await settings.find(mine)).toEqual({
      ...chosen,
      transcriptionProvider: 'openai',
      transcriptionModel: null,
      polishProvider: null,
    });
  });

  it('replaces the whole row, a choice set back to automatic included', async () => {
    const mine = await workspace();
    await settings.put(mine, chosen);
    const next = { ...DEFAULT_VOICE_SETTINGS, synthesisProvider: 'elevenlabs' as const };
    await settings.put(mine, next);

    expect(await settings.find(mine)).toEqual(next);
  });
});
