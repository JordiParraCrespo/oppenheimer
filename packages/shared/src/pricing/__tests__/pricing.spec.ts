import { describe, expect, it } from 'vitest';
import { ANTIGRAVITY_AGENT } from '../../agents/antigravity';
import { CODEX_MODELS } from '../../agents/codex-models';
import { BOT_PROVIDER_CATALOG } from '../../schemas/bot.schema';
import { costOf, priceOf } from '../index';

const tokens = (over: Partial<Parameters<typeof costOf>[0]['tokens']> = {}) => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...over,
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

describe('priceOf', () => {
  // Transcripts write the dated id; the table keys the undated one.
  it('finds a dated model id under its undated row', () => {
    expect(priceOf('claude-sonnet-4-20250514')).toEqual(priceOf('claude-sonnet-4'));
    expect(priceOf('claude-opus-4-5-20251101')?.output).toBe(25);
  });

  // A name that only looks like a table key on a prototype is not a model.
  it('finds nothing for a name that is not a row', () => {
    expect(priceOf('constructor')).toBeNull();
    expect(priceOf('claude-opus')).toBeNull();
  });

  // A model a bot, Codex or Antigravity offers is priced, or known to have no
  // published price. Regression: a model added to a picker without its price,
  // so everything it did dropped out of the cost.
  it('prices every model the pickers offer, but for those with no published price', () => {
    const offered = [
      ...Object.values(BOT_PROVIDER_CATALOG).flatMap((provider) => provider.models),
      ...CODEX_MODELS,
      ...ANTIGRAVITY_AGENT.models,
    ].map((model) => model.id);
    const unpriced = [...new Set(offered)].filter((id) => priceOf(id) === null);
    expect(unpriced).toEqual(['grok-build-0.1']);
  });
});
