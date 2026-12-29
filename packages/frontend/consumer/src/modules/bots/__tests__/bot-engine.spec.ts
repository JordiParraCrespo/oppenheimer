import { describe, expect, it } from 'vitest';
import { botEffort, botModel, keyedProviderFor } from '../bot-engine';

describe('botModel and botEffort', () => {
  it('names the provider’s default model for a bot that has not picked one', () => {
    expect(botModel('anthropic', null)).toBe('claude-opus-5-6');
    expect(botModel('glm', null)).toBe('glm-5.4');
    expect(botModel('anthropic', 'claude-haiku-4-5')).toBe('claude-haiku-4-5');
  });

  it('shows the bot’s level when its model offers it, the model’s default when not', () => {
    expect(botEffort('anthropic', 'claude-fable-5-1', 'low')?.value).toBe('low');
    expect(botEffort('anthropic', 'claude-fable-5-1', 'ultra')?.value).toBe('high');
  });

  // What breaks this: the chip says Low for a bot on Auto on GPT-6.2 Sol while
  // its turns run at medium, the bot floor.
  it('shows what a bot on Auto runs at: the floor above a low default, the model’s default otherwise', () => {
    expect(botEffort('chatgpt', 'gpt-6.2-sol', null)?.value).toBe('medium');
    expect(botEffort('anthropic', 'claude-fable-5-2', null)?.value).toBe('high');
  });

  it('draws no effort for a model that takes none', () => {
    expect(botEffort('anthropic', 'claude-haiku-4-5', 'medium')).toBeNull();
  });
});

describe('keyedProviderFor', () => {
  it('moves a bot with no key to the first provider, in preference order, that has one', () => {
    expect(keyedProviderFor(['openai', 'glm'], 'anthropic')).toBe('openai');
    expect(keyedProviderFor(['glm', 'chatgpt'], 'anthropic')).toBe('chatgpt');
  });

  it('leaves a bot whose provider has a key, or when no provider has one', () => {
    expect(keyedProviderFor(['anthropic', 'openai'], 'anthropic')).toBeUndefined();
    expect(keyedProviderFor([], 'anthropic')).toBeUndefined();
  });
});
