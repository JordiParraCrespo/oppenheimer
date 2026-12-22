/**
 * What a model's tokens would cost at API prices, from a table the repository
 * keeps. No agent reports that for an interactive session on a plan, so this is
 * the only place a dollar figure is made from tokens.
 */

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
