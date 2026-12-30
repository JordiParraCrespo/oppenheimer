/**
 * What a model's tokens would cost at API prices, from a table the repository
 * keeps. No agent reports that for an interactive session on a plan, so this is
 * the only place a dollar figure is made from tokens.
 */
import { SafeMath } from '@oppenheimer/math';
import { MODEL_EFFORT_SUFFIX } from '../agents/effort-levels.js';
import { decimalOf } from '../decimal/index.js';
import { MODEL_PRICES, type ModelPrice } from './model-prices.js';

export { MODEL_PRICES, type ModelPrice };

/** A trailing release date, `-YYYYMMDD`. */
const DATE_SUFFIX = /-\d{8}$/;

/** The table's row for a model id as an agent wrote it, or null when it has none. */
export function priceOf(model: string | null | undefined): ModelPrice | null {
  if (!model) return null;
  const id = model.trim().toLowerCase().replace(DATE_SUFFIX, '');
  if (Object.hasOwn(MODEL_PRICES, id)) return MODEL_PRICES[id] ?? null;
  const base = id.replace(MODEL_EFFORT_SUFFIX, '');
  return Object.hasOwn(MODEL_PRICES, base) ? (MODEL_PRICES[base] ?? null) : null;
}

/** Tokens of one model, the way a turn or a meter bucket counts them. */
export interface TokenCounts {
  /** Input not read from the cache. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/**
 * The input a model read fresh, where a provider counts what it read from the
 * cache and wrote to it as input too: a bot's turns do, a `TokenCounts` does
 * not. Never below zero, for a provider whose cached share is reported past
 * its input.
 */
export function freshInputTokens(counts: Omit<TokenCounts, 'outputTokens'>): number {
  return Math.max(0, counts.inputTokens - counts.cacheReadTokens - counts.cacheWriteTokens);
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
