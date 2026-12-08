import type { LinePoint } from '@oppenheimer/design-system-web';
import type {
  AnalyticsSourceFigures,
  LimitPace,
  ToolAnalyticsTool,
} from '@oppenheimer/frontend-consumer';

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

/**
 * Tokens a session's model response read and wrote, cache included, so a
 * long session's context shows. Sessions only: a bot's messages are its
 * chat's, a different unit. `null` with no messages.
 */
export function tokensPerMessage(sessions: TokenFigures & { messages: number }): number | null {
  if (sessions.messages === 0) return null;
  return (allInput(sessions) + sessions.outputTokens) / sessions.messages;
}

/** A share as a whole percent, for a figure ("82%"). */
export function percentOf(share: number): number {
  return Math.round(share * 100);
}

/** The tools whose calls grew most against the range before, the new ones among them. */
export function grownTools(tools: readonly ToolAnalyticsTool[], limit: number) {
  return tools
    .filter((tool) => tool.calls > tool.previousCalls)
    .sort(
      (a, b) =>
        b.calls - b.previousCalls - (a.calls - a.previousCalls) || a.tool.localeCompare(b.tool),
    )
    .slice(0, limit);
}

/** The fewest calls a tool needs before its failure rate is ranked: one failed call of two is noise. */
export const FAILURE_RATE_MIN_CALLS = 5;

/** Tools by the share of their calls that failed, those with too few calls or no report left out. */
export function failingTools(tools: readonly ToolAnalyticsTool[], limit: number) {
  return tools
    .flatMap((tool) =>
      tool.errors !== null && tool.errors > 0 && tool.measuredCalls >= FAILURE_RATE_MIN_CALLS
        ? [{ tool, rate: tool.errors / tool.measuredCalls }]
        : [],
    )
    .sort((a, b) => b.rate - a.rate || b.tool.calls - a.tool.calls)
    .slice(0, limit);
}

/**
 * The account whose week runs out first, the headline of the Limits page:
 * one that ran out, then the earliest run-out, then one that lasts, then one
 * not measured. `undefined` when no account reports a weekly window.
 */
export function tightestPace(pace: readonly LimitPace[]): LimitPace | undefined {
  const rank = (row: LimitPace) =>
    row.status === 'ranOut'
      ? 0
      : row.status === 'runsOut'
        ? 1
        : row.status === 'doesNotRunOut'
          ? 2
          : 3;
  return [...pace].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.runsOutAt ?? Number.POSITIVE_INFINITY) - (b.runsOutAt ?? Number.POSITIVE_INFINITY) ||
      (b.usedPercent ?? -1) - (a.usedPercent ?? -1),
  )[0];
}

/**
 * A rate's or a level's chart points: each label with every series' value
 * there. A value nothing measured (a day with no input, an hour before the
 * first reading or after now) stays `null`, a gap in the line. Drawn at 0 it
 * would read as a rate of 0, or on the Limits page as a reset.
 */
export function gapPoints(
  labels: readonly string[],
  series: Readonly<Record<string, readonly (number | null)[]>>,
): LinePoint[] {
  return labels.map((label, i) => ({
    label,
    values: Object.fromEntries(
      Object.entries(series).map(([key, values]) => [key, values[i] ?? null]),
    ),
  }));
}
