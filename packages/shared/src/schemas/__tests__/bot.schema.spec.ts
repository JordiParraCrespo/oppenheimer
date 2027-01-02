import { describe, expect, it } from 'vitest';
import {
  BOT_MEMORY_FACT_MAX,
  BOT_MEMORY_FACTS_MAX,
  BOT_PROVIDER_PREFERENCE,
  BOT_PROVIDERS,
  botModelContextWindow,
  botSoulFor,
  decideBotApprovalSchema,
  namedBotApprovalDecision,
  preferredKeyedProvider,
  saveBotMemorySchema,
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

describe('a save of the memory’s document', () => {
  const [one, two] = [
    '0b0e2f7e-54a5-4d8c-9d0f-0a1b2c3d4e5f',
    '1b0e2f7e-54a5-4d8c-9d0f-0a1b2c3d4e5f',
  ] as const;
  const line = (id: string, content = 'Always squash merge.') =>
    ({ id, content, tier: 'log' }) as const;
  const seenAt = '2026-12-30T10:00:00.123Z';
  const takes = (save: object) =>
    saveBotMemorySchema.safeParse({ changed: [], added: [], removed: [], ...save }).success;

  // What breaks this: one fact both changed and removed, where the order the
  // API happens to read them in decides which of the two holds.
  it('names each fact once', () => {
    expect(takes({ added: [line(one)], removed: [{ id: two, seenAt }] })).toBe(true);
    expect(takes({ changed: [{ ...line(one), seenAt }], removed: [{ id: one, seenAt }] })).toBe(
      false,
    );
  });

  it('names it once whichever case its id is written in, and holds at most what a bot keeps', () => {
    const [upper, removed] = [one.toUpperCase(), [{ id: one, seenAt }]];
    expect(takes({ added: [line(upper)], removed })).toBe(false);
    const many = Array.from({ length: BOT_MEMORY_FACTS_MAX + 1 }, () => line(crypto.randomUUID()));
    expect(takes({ added: many.slice(1) })).toBe(true);
    expect(takes({ added: many })).toBe(false);
  });

  // What breaks this: a moved line whose place is dropped on the way in, or a
  // reworded one taken for one put on top.
  it('reads where a line goes, and a changed one with nothing said apart from the top', () => {
    const changed = { ...line(one), seenAt };
    const place = (part: 'changed' | 'added', value: object) =>
      saveBotMemorySchema.parse({ changed: [], added: [], removed: [], [part]: [value] })[part][0]
        ?.after;
    expect(place('changed', { ...changed, after: two })).toBe(two);
    expect(place('changed', { ...changed, after: null })).toBeNull();
    expect(place('changed', changed)).toBeUndefined();
    expect(place('added', { ...line(one), after: two.toUpperCase() })).toBe(two);
    expect(place('added', line(one))).toBeNull();
  });

  it('refuses a line with no words, one too long, and a change that does not say what it was over', () => {
    expect(takes({ added: [line(one, '  ')] })).toBe(false);
    expect(takes({ added: [line(one, 'x'.repeat(BOT_MEMORY_FACT_MAX + 1))] })).toBe(false);
    expect(takes({ changed: [line(one)] })).toBe(false);
  });
});
