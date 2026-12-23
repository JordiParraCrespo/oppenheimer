/**
 * What a model's tokens would cost at API prices, from a table the repository
 * keeps. No agent reports that for an interactive session on a plan, so this is
 * the only place a dollar figure is made from tokens.
 */

import { MODEL_PRICES, type ModelPrice } from './model-prices.js';

export { MODEL_PRICES, type ModelPrice };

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

const PER_MILLION = 1_000_000;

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
  const price = priceOf(model);
  if (!price) return null;
  return (
    (tokens.inputTokens * price.input +
      tokens.outputTokens * price.output +
      tokens.cacheReadTokens * price.cacheRead +
      tokens.cacheWriteTokens * price.cacheWrite) /
    PER_MILLION
  );
}
