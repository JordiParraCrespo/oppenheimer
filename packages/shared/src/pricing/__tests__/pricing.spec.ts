import { describe, expect, it } from 'vitest';
import { ANTIGRAVITY_AGENT } from '../../agents/antigravity';
import { CODEX_MODELS } from '../../agents/codex-models';
import { OPENCODE_MODELS } from '../../agents/opencode-models';
import { BOT_PROVIDER_CATALOG } from '../../schemas/bot.schema';
import { CostTally, costOf, costWeightOf, freshInputTokens, priceOf } from '../index';

const tokens = (over: Partial<Parameters<typeof costOf>[0]['tokens']> = {}) => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...over,
});

describe('freshInputTokens', () => {
  // Regression: a bot's cached input is counted twice, once as input and once as cache.
  it('takes the cached share out of the input, and never answers below zero', () => {
    const counts = { cacheReadTokens: 700, cacheWriteTokens: 200 };
    expect(freshInputTokens({ inputTokens: 1_000, ...counts })).toBe(100);
    expect(freshInputTokens({ inputTokens: 10, ...counts })).toBe(0);
  });
});

describe('costOf', () => {
  // Each kind of token is priced at its own rate. Regression: cache reads
  // priced as input, which multiplies a cached session's cost tenfold.
  it('prices each kind of token at its own rate', () => {
    const cost = costOf({
      model: 'claude-opus-5-5',
      tokens: tokens({
        inputTokens: 1_000_000,
        outputTokens: 1_000_000,
        cacheReadTokens: 1_000_000,
        cacheWriteTokens: 1_000_000,
      }),
    });
    expect(cost).toBeCloseTo(4 + 20 + 0.2 + 5, 10);
  });

  // The agent's own figure wins over the table, even when the table has a row.
  // Regression: a headless turn priced twice, once by the agent and once here.
  it('keeps a cost the agent reported, zero included', () => {
    expect(
      costOf({
        model: 'claude-opus-5-5',
        tokens: tokens({ outputTokens: 10 }),
        reportedCostUsd: 0.42,
      }),
    ).toBe(0.42);
    expect(costOf({ model: 'claude-opus-5-5', tokens: tokens(), reportedCostUsd: 0 })).toBe(0);
  });

  // A model the table does not list has no price, never zero or a neighbour's.
  // Regression: a Codex model shown as costing nothing.
  it('answers null for a model with no row', () => {
    expect(
      costOf({ model: 'gpt-5.3-codex-spark', tokens: tokens({ outputTokens: 1000 }) }),
    ).toBeNull();
    expect(costOf({ model: null, tokens: tokens({ outputTokens: 1000 }) })).toBeNull();
  });
});

describe('exact costs', () => {
  // Regression: as floats, 3 input and 3 cached tokens cost 3.3000000000000007e-7.
  it('prices a few tokens and a great many to the last digit', () => {
    expect(
      costOf({
        model: 'claude-haiku-5-5',
        tokens: tokens({ inputTokens: 3, cacheReadTokens: 3 }),
      }),
    ).toBe(0.00000033);
    expect(
      costOf({ model: 'claude-haiku-5-5', tokens: tokens({ cacheReadTokens: 2 ** 53 }) }),
    ).toBe(90_071_992.54740992);
  });

  // Regression: adding each row's cost as it came drifted from the price of the tokens.
  it('totals many rows as the price of their tokens', () => {
    const tally = new CostTally();
    for (let i = 0; i < 1000; i++) {
      tally.add('claude-sonnet-4-5', tokens({ cacheReadTokens: 1, cacheWriteTokens: 1 }));
      tally.add('claude-sonnet-4-5-20250929', tokens({ outputTokens: 1 }));
    }
    expect(tally.usd()).toBe(0.01905);
  });

  // No price is not a price of zero, and no tokens of a priced model is.
  // $134,217,728.00499999 is a digit more than a number holds. What breaks
  // this: the decimal read back off the number instead of summed.
  it('hands on every digit as a decimal, where the number has fewer', () => {
    const tally = new CostTally();
    expect(tally.usdDecimal()).toBeNull();
    tally.add('claude-opus-4-5', tokens({ outputTokens: 5_368_709_120_199 }));
    tally.add('claude-haiku-5-5', tokens({ cacheReadTokens: 2_499 }));
    expect(tally.usdDecimal()).toBe('134217728.00499999');
    expect(tally.usd()).toBe(134217728.005);
  });

  it('tells nothing priced from a cost of zero, and leaves the caller its counts', () => {
    const tally = new CostTally();
    expect(tally.add('some-new-model', tokens({ outputTokens: 5 }))).toBe(false);
    expect(tally.usd()).toBeNull();
    const row = tokens();
    expect(tally.add('claude-opus-5-5', row)).toBe(true);
    expect(tally.usd()).toBe(0);
    tally.add('claude-opus-5-5', tokens({ outputTokens: 1 }));
    expect(row.outputTokens).toBe(0);
  });
});

describe('costWeightOf', () => {
  // The plan's share is split by it. Regression: a rate left out or swapped here
  // would split the week by other prices than the ones the screen shows.
  it('weighs tokens as costOf prices them, and answers null with no price', () => {
    const spent = tokens({
      inputTokens: 1_234,
      outputTokens: 567,
      cacheReadTokens: 89_012,
      cacheWriteTokens: 3_456,
    });
    const cost = costOf({ model: 'claude-opus-5-5', tokens: spent });
    expect(costWeightOf('claude-opus-5-5', spent)).toBeCloseTo(cost ?? 0, 12);
    expect(costWeightOf('some-new-model', spent)).toBeNull();
  });
});

describe('priceOf', () => {
  // Transcripts write the dated id; the table keys the undated one.
  it('finds a dated model id under its undated row', () => {
    expect(priceOf('claude-sonnet-4-20250514')).toEqual(priceOf('claude-sonnet-4'));
    expect(priceOf('claude-opus-4-5-20251101')?.output).toBe(25);
  });

  // Antigravity appends its effort level (`gemini-4-neon-high`) in its transcript.
  it('finds an effort-suffixed Antigravity model id under its base row', () => {
    expect(priceOf('gemini-4-neon-high')).toEqual(priceOf('gemini-4-neon'));
    expect(priceOf('gemini-4-hydrogen-medium')).toEqual(priceOf('gemini-4-hydrogen'));
    expect(priceOf('gemini-3.8-flash-xhigh')).toEqual(priceOf('gemini-3.8-flash'));
  });

  // A name that only looks like a table key on a prototype is not a model.
  it('finds nothing for a name that is not a row', () => {
    expect(priceOf('constructor')).toBeNull();
    expect(priceOf('claude-opus')).toBeNull();
  });

  // A model a bot, Codex, Antigravity or OpenCode offers is priced, or known to have no
  // published price. Regression: a model added to a picker without its price,
  // so everything it did dropped out of the cost.
  it('prices every model the pickers offer, but for those with no published price', () => {
    const offered = [
      ...Object.values(BOT_PROVIDER_CATALOG).flatMap((provider) => provider.models),
      ...CODEX_MODELS,
      ...ANTIGRAVITY_AGENT.models,
      // OpenCode writes the model without the provider it is picked under.
      ...OPENCODE_MODELS.map((model) => ({ id: model.id.slice(model.id.indexOf('/') + 1) })),
    ].map((model) => model.id);
    const unpriced = [...new Set(offered)].filter((id) => priceOf(id) === null);
    expect(unpriced).toEqual([
      'grok-build-0.1',
      'glm-5.3-highspeed',
      'qwen3.8-max',
      'qwen3.8-flash',
    ]);
  });
});
