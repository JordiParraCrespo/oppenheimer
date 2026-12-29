import type { LimitPace } from './ai-pages';
import type { AnalyticsSourceFigures } from './analytics';

type TokenFigures = Pick<
  AnalyticsSourceFigures,
  'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'
>;

/** Every token a source read or wrote: fresh input, cache reads and writes, and output. */
const allInput = (figures: TokenFigures) =>
  figures.inputTokens + figures.cacheReadTokens + figures.cacheWriteTokens;

/**
 * Cache reads as a share of all input, 0 to 1: how much of the context was
 * paid at the cache's price. `null` with no input, which is not a rate of 0.
 */
export function cacheHitRate(...sources: readonly (TokenFigures | null)[]): number | null {
  const counted = sources.filter((source): source is TokenFigures => source !== null);
  const input = counted.reduce((sum, source) => sum + allInput(source), 0);
  if (input === 0) return null;
  return counted.reduce((sum, source) => sum + source.cacheReadTokens, 0) / input;
}

/** One model response's tokens on average, in all and by what they were. */
export interface MessageTokens {
  total: number;
  /** Input read from the cache. */
  cached: number;
  /** Input written to the cache. */
  written: number;
  /** Input the cache had no part in. */
  fresh: number;
  output: number;
}

/**
 * The tokens a session's model response read and wrote, cache included, so a
 * long session's context shows. Sessions only: a bot's messages are its
 * chat's, a different unit. `null` with no messages.
 */
export function messageTokens(sessions: TokenFigures & { messages: number }): MessageTokens | null {
  const { messages } = sessions;
  if (messages === 0) return null;
  return {
    total: (allInput(sessions) + sessions.outputTokens) / messages,
    cached: sessions.cacheReadTokens / messages,
    written: sessions.cacheWriteTokens / messages,
    fresh: sessions.inputTokens / messages,
    output: sessions.outputTokens / messages,
  };
}

/** Which week is the tightest, by how its pace stands. */
const PACE_RANK = {
  ranOut: 0,
  runsOut: 1,
  doesNotRunOut: 2,
  notMeasured: 3,
} as const satisfies Record<LimitPace['status'], number>;

/**
 * The account whose week runs out first, the headline of the Limits page:
 * one that ran out, then the earliest run-out, then one that lasts, then one
 * not measured. `undefined` when no account reports a weekly window.
 */
export function tightestPace(pace: readonly LimitPace[]): LimitPace | undefined {
  const rank = (row: LimitPace) => PACE_RANK[row.status];
  return [...pace].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.runsOutAt ?? Number.POSITIVE_INFINITY) - (b.runsOutAt ?? Number.POSITIVE_INFINITY) ||
      (b.usedPercent ?? -1) - (a.usedPercent ?? -1),
  )[0];
}
