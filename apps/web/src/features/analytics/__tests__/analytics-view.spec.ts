import type { AnalyticsModel, AnalyticsTotals } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { daysOf } from '../lib/analytics-search';
import { costDetailOf, modelSeriesOf, shareOf } from '../lib/analytics-view';

const model = (name: string, byDay: number[]): AnalyticsModel => ({
  model: name,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  tokens: byDay.reduce((a, b) => a + b, 0),
  tokensByDay: byDay,
  messages: 0,
  sessions: 0,
  costUsd: null,
});

// Ten models drew ten colours the palette does not have: past the first few,
// the rest are one line, and no day of theirs is lost.
describe('modelSeriesOf', () => {
  it('keeps the first models and sums the rest day by day', () => {
    const lines = modelSeriesOf(
      [model('a', [5, 5]), model('b', [3, 0]), model('c', [1, 2]), model('d', [0, 4])],
      2,
    );
    expect(lines.map((line) => [line.model, line.byDay])).toEqual([
      ['a', [5, 5]],
      ['b', [3, 0]],
      [null, [1, 6]],
    ]);
  });

  it('adds no line for the rest when nothing is left over', () => {
    expect(modelSeriesOf([model('a', [1])], 3)).toHaveLength(1);
  });
});

describe('shareOf', () => {
  it('is 0 of nothing rather than NaN', () => {
    expect(shareOf(0, 0)).toBe(0);
    expect(shareOf(1, 3)).toBe(33);
  });
});

// A range ends today and counts today: "7 days" is today and the six before.
describe('daysOf', () => {
  it('ends on today, both ends included', () => {
    expect(daysOf('d7', '2026-12-04')).toEqual({ from: '2026-11-28', to: '2026-12-04' });
    expect(daysOf('today', '2026-12-04')).toEqual({ from: '2026-12-04', to: '2026-12-04' });
  });
});

// Regression: a fully priced range set against one that left tokens out
// compared $100 with a $5 priced subtotal and read "+1900%".
describe('costDetailOf', () => {
  const totals = (unpricedTokens: number) =>
    ({ costUsd: unpricedTokens ? 5 : 100, unpricedTokens }) as AnalyticsTotals;

  it('draws a change only when neither range left tokens unpriced', () => {
    expect(costDetailOf(totals(0), totals(0))).toBe('change');
    expect(costDetailOf(totals(0), null)).toBe('change');
  });

  it('says the range before is incomplete rather than comparing with it', () => {
    expect(costDetailOf(totals(0), totals(900))).toBe('previousUnpriced');
  });

  it("names this range's unpriced tokens first", () => {
    expect(costDetailOf(totals(550), totals(900))).toBe('unpriced');
  });
});
