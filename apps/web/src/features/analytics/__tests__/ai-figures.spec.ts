import type { LimitPace, ToolAnalyticsTool } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import {
  cacheHitRate,
  failingTools,
  gapPoints,
  grownTools,
  tightestPace,
  tokensPerMessage,
} from '../lib/ai-figures';

const tokens = (inputTokens: number, cacheReadTokens: number, outputTokens = 0) => ({
  inputTokens,
  outputTokens,
  cacheReadTokens,
  cacheWriteTokens: 0,
});

const tool = (
  name: string,
  calls: number,
  previousCalls: number,
  errors: number | null,
  measuredCalls = errors === null ? 0 : calls,
) =>
  ({
    source: 'sessions',
    tool: name,
    server: null,
    calls,
    errors,
    measuredCalls,
    previousCalls,
    callsByDay: [],
    errorsByDay: [],
  }) satisfies ToolAnalyticsTool;

const pace = (over: Partial<LimitPace>): LimitPace => ({
  hostId: 'h',
  agent: 'claude-code',
  status: 'doesNotRunOut',
  gap: null,
  usedPercent: 10,
  observedAt: 0,
  windowStartsAt: 0,
  resetsAt: 1,
  perDay: 1,
  projectedPercent: 10,
  runsOutAt: null,
  ...over,
});

describe('cacheHitRate', () => {
  // The rate is over both sources' input together, not an average of two
  // rates. Regression: averaging gave a bot's tiny chat the weight of every session.
  it('reads cache reads over all input across the sources given', () => {
    expect(cacheHitRate(tokens(100, 900), tokens(100, 0))).toBeCloseTo(900 / 1100);
  });

  // Not measured is not zero: with no input there is no rate, and bots left
  // out by a project are skipped, not read as empty.
  it('has no rate without input, and skips a source that was left out', () => {
    expect(cacheHitRate(tokens(0, 0), null)).toBeNull();
    expect(cacheHitRate(tokens(50, 50), null)).toBe(0.5);
  });
});

describe('tokensPerMessage', () => {
  it('counts the context a response read, cache included, and none without messages', () => {
    expect(tokensPerMessage({ ...tokens(100, 800, 100), messages: 2 })).toBe(500);
    expect(tokensPerMessage({ ...tokens(100, 0), messages: 0 })).toBeNull();
  });
});

describe('the Tools page lists', () => {
  it('ranks tools by how much they grew, a new one by all its calls', () => {
    const grown = grownTools(
      [tool('Read', 10, 9, 0), tool('Bash', 6, 0, 0), tool('Edit', 1, 3, 0)],
      5,
    );
    expect(grown.map((row) => row.tool)).toEqual(['Bash', 'Read']);
  });

  // A tool nobody reported failures for has no rate, and one failure in two
  // calls is noise: neither is ranked.
  it('ranks failure rates only for tools with reported failures and enough calls', () => {
    const failing = failingTools(
      [
        tool('Bash', 10, 0, 5),
        tool('Read', 9, 0, null),
        tool('Edit', 2, 0, 1),
        tool('Grep', 20, 0, 2),
      ],
      5,
    );
    expect(failing.map((row) => [row.tool.tool, row.rate])).toEqual([
      ['Bash', 0.5],
      ['Grep', 0.1],
    ]);
  });

  // 3 of the 6 calls that were reported failed; the other 94 said nothing.
  // Regression: dividing by every call ranked it at 3%, under healthier tools.
  it('divides a failure rate by the calls whose outcome was reported', () => {
    const [failing] = failingTools([tool('Bash', 100, 0, 3, 6)], 5);
    expect(failing?.rate).toBe(0.5);
  });
});

describe('tightestPace', () => {
  it('heads with the week that runs out first, and a measured week before an unmeasured one', () => {
    const late = pace({ hostId: 'late', status: 'runsOut', runsOutAt: 50 });
    const early = pace({ hostId: 'early', status: 'runsOut', runsOutAt: 20 });
    const unknown = pace({ hostId: 'unknown', status: 'notMeasured', gap: 'noReset' });
    expect(tightestPace([unknown, late, early])?.hostId).toBe('early');
    expect(tightestPace([unknown, pace({ hostId: 'lasts' })])?.hostId).toBe('lasts');
    expect(tightestPace([])).toBeUndefined();
  });
});

describe('gapPoints', () => {
  // A limit curve at 0 before its first reading and after now read as resets that never happened.
  it('keeps a value nothing measured as a gap, never 0', () => {
    const points = gapPoints(['Nov 8', 'Nov 9', 'Nov 10', 'Nov 11'], {
      week: [null, 40, 55, null],
    });
    expect(points.map((point) => point.values.week)).toEqual([null, 40, 55, null]);
  });

  it('keeps a measured 0, the drop a reset draws', () => {
    expect(gapPoints(['Nov 8', 'Nov 9'], { week: [80, 0] })[1]?.values.week).toBe(0);
  });

  it('leaves a series shorter than the labels with gaps at the end', () => {
    expect(gapPoints(['Nov 8', 'Nov 9'], { rate: [50] })[1]?.values.rate).toBeNull();
  });
});
