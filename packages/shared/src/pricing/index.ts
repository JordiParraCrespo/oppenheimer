/**
 * What a model's tokens would cost at API prices, from a table the repository
 * keeps. No agent reports that for an interactive session on a plan, so this is
 * the only place a dollar figure is made from tokens.
 */
import { SafeMath } from '@oppenheimer/math';
import { decimalOf } from '../decimal/index.js';

/** One model's list price, in US dollars per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  /** A write to the 5-minute cache; the 1-hour write costs more and is not told apart. */
  cacheWrite: number;
  /** Where the figures were read. */
  source: string;
  /** When they were read, `YYYY-MM-DD`. */
  readOn: string;
}

const ANTHROPIC = 'https://platform.claude.com/docs/en/about-claude/pricing';
const READ_ON = '2026-12-22';

const anthropic = (input: number, cacheWrite: number, cacheRead: number, output: number) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
  source: ANTHROPIC,
  readOn: READ_ON,
});

/**
 * The list prices, by the model id an agent writes in its transcript with any
 * date suffix taken off (`claude-sonnet-4-20250514` is `claude-sonnet-4`).
 *
 * Claude Haiku 5.5 costs more for a prompt over 100,000 tokens; a session's
 * tokens are counted per hour, not per request, so it is priced at the lower
 * tier. A model missing here has no price, and is never given a guessed one.
 */
export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-fable-5-2': anthropic(8, 10, 0.2, 40),
  'claude-mythos-5-2': anthropic(8, 10, 0.2, 40),
  'claude-fable-5-1': anthropic(10, 12.5, 0.25, 50),
  'claude-mythos-5-1': anthropic(10, 12.5, 0.25, 50),
  'claude-fable-5': anthropic(10, 12.5, 1, 50),
  'claude-mythos-5': anthropic(10, 12.5, 1, 50),
  'claude-opus-5-6': anthropic(4, 5, 0.2, 20),
  'claude-opus-5-5': anthropic(4, 5, 0.2, 20),
  'claude-opus-5': anthropic(5, 6.25, 0.5, 25),
  'claude-opus-4-8': anthropic(5, 6.25, 0.5, 25),
  'claude-opus-4-7': anthropic(5, 6.25, 0.5, 25),
  'claude-opus-4-6': anthropic(5, 6.25, 0.5, 25),
  'claude-opus-4-5': anthropic(5, 6.25, 0.5, 25),
  'claude-opus-4-1': anthropic(15, 18.75, 1.5, 75),
  'claude-opus-4': anthropic(15, 18.75, 1.5, 75),
  'claude-sonnet-5-6': anthropic(2, 2.5, 0.1, 10),
  'claude-sonnet-5-5': anthropic(2, 2.5, 0.1, 10),
  'claude-sonnet-5': anthropic(2, 2.5, 0.2, 10),
  'claude-sonnet-4-6': anthropic(3, 3.75, 0.3, 15),
  'claude-sonnet-4-5': anthropic(3, 3.75, 0.3, 15),
  'claude-sonnet-4': anthropic(3, 3.75, 0.3, 15),
  'claude-haiku-5-5': anthropic(0.1, 0.125, 0.01, 0.5),
  'claude-haiku-4-5': anthropic(1, 1.25, 0.1, 5),
};

/** A trailing release date, `-YYYYMMDD`. */
const DATE_SUFFIX = /-\d{8}$/;

/** The table's row for a model id as an agent wrote it, or null when it has none. */
export function priceOf(model: string | null | undefined): ModelPrice | null {
  if (!model) return null;
  const id = model.trim().toLowerCase().replace(DATE_SUFFIX, '');
  return Object.hasOwn(MODEL_PRICES, id) ? (MODEL_PRICES[id] ?? null) : null;
}

/** Tokens of one model, the way a turn or a meter bucket counts them. */
export interface TokenCounts {
  /** Input not read from the cache. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface CostInput {
  model: string | null | undefined;
  tokens: TokenCounts;
  /** What the agent itself said the tokens cost, when it said (a headless turn). */
  reportedCostUsd?: number | null;
}

const ONE_MILLIONTH = '0.000001';

/**
 * What a set of token counts costs, exact. The counts are summed as the
 * integers they are and each model's sum is priced once, when read, so a total
 * over any number of rows is the price of its tokens, with no drift.
 */
export class CostTally {
  private readonly counts = new Map<ModelPrice, TokenCounts>();

  /** Counts `tokens` at the model's price; false, counting nothing, when the table has none. */
  add(model: string | null | undefined, tokens: TokenCounts): boolean {
    const price = priceOf(model);
    if (!price) return false;
    const sum = this.counts.get(price);
    if (sum) {
      sum.inputTokens += tokens.inputTokens;
      sum.outputTokens += tokens.outputTokens;
      sum.cacheReadTokens += tokens.cacheReadTokens;
      sum.cacheWriteTokens += tokens.cacheWriteTokens;
    } else {
      this.counts.set(price, {
        inputTokens: tokens.inputTokens,
        outputTokens: tokens.outputTokens,
        cacheReadTokens: tokens.cacheReadTokens,
        cacheWriteTokens: tokens.cacheWriteTokens,
      });
    }
    return true;
  }

  /** In US dollars, as a number for the wire; null when nothing with a price was counted. */
  usd(): number | null {
    const exact = this.usdDecimal();
    return exact === null ? null : Number(exact);
  }

  /** `usd` with every digit, as a decimal string for `SafeMath`: what a sum or a quotient starts from. */
  usdDecimal(): string | null {
    if (this.counts.size === 0) return null;
    let perMillion = '0';
    for (const [price, tokens] of this.counts) {
      for (const [count, rate] of [
        [tokens.inputTokens, price.input],
        [tokens.outputTokens, price.output],
        [tokens.cacheReadTokens, price.cacheRead],
        [tokens.cacheWriteTokens, price.cacheWrite],
      ] as const) {
        if (count === 0) continue;
        perMillion = SafeMath.add(perMillion, SafeMath.multiply(decimalOf(count), decimalOf(rate)));
      }
    }
    return SafeMath.multiply(perMillion, ONE_MILLIONTH);
  }
}

/**
 * The one rule a dollar figure is made by: the agent's own cost when it
 * reported one, otherwise the table's price for the tokens, otherwise null,
 * which a reader shows as "no price" and never as zero.
 */
export function costOf({ model, tokens, reportedCostUsd }: CostInput): number | null {
  if (
    reportedCostUsd !== null &&
    reportedCostUsd !== undefined &&
    Number.isFinite(reportedCostUsd)
  ) {
    return reportedCostUsd;
  }
  const tally = new CostTally();
  tally.add(model, tokens);
  return tally.usd();
}

/**
 * The same price as a float: a weight to split a measured percent by, over
 * every hour of a range, where exact decimals cost time and change nothing.
 * Never a dollar figure; that is `costOf` or a `CostTally`.
 */
export function costWeightOf(model: string, tokens: TokenCounts): number | null {
  const price = priceOf(model);
  if (!price) return null;
  return (
    (tokens.inputTokens * price.input +
      tokens.outputTokens * price.output +
      tokens.cacheReadTokens * price.cacheRead +
      tokens.cacheWriteTokens * price.cacheWrite) /
    1_000_000
  );
}
