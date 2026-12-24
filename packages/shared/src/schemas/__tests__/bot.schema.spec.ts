import { describe, expect, it } from 'vitest';
import {
  BOT_PROVIDER_PREFERENCE,
  BOT_PROVIDERS,
  botModelContextWindow,
  botSoulFor,
  decideBotApprovalSchema,
  namedBotApprovalDecision,
  preferredKeyedProvider,
} from '../bot.schema.js';

describe('a new bot’s soul', () => {
  it.each(['Ana', '$$', "Cash $' Co", '$&', '$`'])('says the name %s as it was typed', (name) => {
    expect(botSoulFor(name)).toContain(`\nYou are ${name}. You are becoming someone`);
    expect(botSoulFor(name)).toHaveLength(botSoulFor('').length + name.length);
  });
});

describe('bot provider preference', () => {
  // A provider added to the catalog and not here would never be fallen back to.
  it('lists every catalog provider exactly once', () => {
    expect([...BOT_PROVIDER_PREFERENCE].sort()).toEqual([...BOT_PROVIDERS].sort());
  });

  it('picks the first keyed provider in preference order, not catalog order', () => {
    expect(preferredKeyedProvider(['glm', 'chatgpt'])).toBe('chatgpt');
    expect(preferredKeyedProvider([])).toBeUndefined();
  });
});

describe('a decision on a Needs input card', () => {
  const named = (body: unknown) => namedBotApprovalDecision(decideBotApprovalSchema.parse(body));

  // The older body said how far a yes goes in `reach`; dropping it would turn an Always allow into a yes to one call.
  it('reads the older approve with a reach as the decision it meant', () => {
    expect(named({ decision: 'approve' })).toBe('approve');
    expect(named({ decision: 'approve', reach: 'tool' })).toBe('approve_always');
    expect(named({ decision: 'approve', reach: 'subject' })).toBe('approve_for_subject');
  });

  it('keeps a named decision whatever reach rides with it', () => {
    expect(named({ decision: 'stop', reach: 'tool' })).toBe('stop');
    expect(named({ decision: 'approve_always' })).toBe('approve_always');
  });
});

describe('botModelContextWindow', () => {
  // What breaks this: a ChatGPT sign-in turn given the API's larger window
  // for the same model id, so it runs past what the ChatGPT backend takes.
  it('reads the window of the provider the model runs on, not the model id alone', () => {
    expect(botModelContextWindow('openai', 'gpt-6.2-sol')).toBe(922_000);
    expect(botModelContextWindow('chatgpt', 'gpt-6.2-sol')).toBe(500_000);
  });

  // What breaks this: a bot left on its provider's default model folding
  // within the fallback window because the default is looked up by no id.
  it("reads the provider's default model when the bot names none", () => {
    expect(botModelContextWindow('glm', null)).toBe(1_000_000);
    expect(botModelContextWindow('gemini', null)).toBe(1_048_576);
  });

  it('knows no window for a model the catalog does not list', () => {
    expect(botModelContextWindow('openai', 'gpt-6-luna')).toBeNull();
    expect(botModelContextWindow('anthropic', null)).toBeNull();
  });
});
