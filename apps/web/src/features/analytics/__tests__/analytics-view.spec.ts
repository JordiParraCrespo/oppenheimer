import type { AnalyticsTotals } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { daysOf } from '../lib/analytics-search';
import { costDetailOf, peakDayOf, shareOf, toolNameOf } from '../lib/analytics-view';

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

// The Tools list shows an MCP tool by its own name beside its server; a tool
// whose own name has `__` in it kept only its first part.
describe('toolNameOf', () => {
  it('strips the MCP prefix and server, and keeps the rest whole', () => {
    expect(toolNameOf('mcp__github__get_pull_request')).toBe('get_pull_request');
    expect(toolNameOf('mcp__db__run__query')).toBe('run__query');
  });

  it('leaves a built-in tool as it is', () => {
    expect(toolNameOf('Bash')).toBe('Bash');
    expect(toolNameOf('my__tool')).toBe('my__tool');
  });
});

// The line under a headline figure names its busiest day; on a one-day range
// it would only repeat the figure, and an empty range has no busiest day.
describe('peakDayOf', () => {
  const days = ['2026-12-01', '2026-12-02', '2026-12-03'];

  it('names the day with the most, the earlier one on a tie', () => {
    expect(peakDayOf(days, [3, 9, 9])).toBe('2026-12-02');
  });

  it('names none for one day or nothing measured', () => {
    expect(peakDayOf(['2026-12-01'], [5])).toBeNull();
    expect(peakDayOf(days, [0, 0, 0])).toBeNull();
  });
});
