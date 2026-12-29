import { describe, expect, it } from 'vitest';
import { cacheHitRate, messageTokens, tightestPace } from '../ai-figures';
import type { LimitPace } from '../ai-pages';

const tokens = (inputTokens: number, cacheReadTokens: number, outputTokens = 0) => ({
  inputTokens,
  outputTokens,
  cacheReadTokens,
  cacheWriteTokens: 0,
});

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

describe('messageTokens', () => {
  it('counts the context a response read, cache included, and none without messages', () => {
    expect(messageTokens({ ...tokens(100, 800, 60), cacheWriteTokens: 40, messages: 2 })).toEqual({
      total: 500,
      cached: 400,
      written: 20,
      fresh: 50,
      output: 30,
    });
    expect(messageTokens({ ...tokens(100, 0), messages: 0 })).toBeNull();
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
