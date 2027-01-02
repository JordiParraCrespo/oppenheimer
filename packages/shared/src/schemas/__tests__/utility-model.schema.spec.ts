import { describe, expect, it } from 'vitest';
import { BOT_PROVIDER_CATALOG } from '../bot.schema.js';
import { UTILITY_MODEL_OFF, utilityModelSettingsSchema } from '../utility-model.schema.js';
import { refusedAt } from './refused-at.spec-support.js';

describe('utilityModelSettingsSchema', () => {
  const model = BOT_PROVIDER_CATALOG.anthropic.models[0].id;

  it('takes a model of the provider chosen, or its default', () => {
    expect(refusedAt(utilityModelSettingsSchema, { provider: 'anthropic', model })).toEqual([]);
    expect(refusedAt(utilityModelSettingsSchema, { provider: 'anthropic', model: null })).toEqual(
      [],
    );
  });

  // What breaks this: a model kept beside a provider that cannot run it, which is then sent to it.
  it.each(['openai', UTILITY_MODEL_OFF, null])('refuses it beside %j', (provider) => {
    expect(refusedAt(utilityModelSettingsSchema, { provider, model })).toEqual(['model']);
    expect(refusedAt(utilityModelSettingsSchema, { provider, model: null })).toEqual([]);
  });
});
