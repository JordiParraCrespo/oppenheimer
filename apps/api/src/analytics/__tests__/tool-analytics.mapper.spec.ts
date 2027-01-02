/**
 * The Tools page's failing list as the response draws it: each rate is the
 * exact quotient of the integer counts, four places, half up, while the order
 * stays the domain's (`tool-analytics.policy.spec.ts` covers the ranking).
 */
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { type SessionToolDayRow, toolReport } from '../domain/tool-analytics.policy';
import { ToolAnalyticsResponseMapper } from '../dtos/tool-analytics-response.mapper';

const DAY = '2026-12-04';

const used = (tool: string, calls: number, errors: number | null): SessionToolDayRow => ({
  projectId: testId('web'),
  day: DAY,
  tool,
  calls,
  errors,
});

const failingOf = (rows: SessionToolDayRow[]) =>
  new ToolAnalyticsResponseMapper().toToolsResponse({
    range: { from: DAY, to: DAY, timeZone: 'UTC', projectId: null },
    previous: { from: '2026-12-03', to: '2026-12-03' },
    botsLeftOut: false,
    days: [DAY],
    report: toolReport({ sessions: rows, bots: [] }, { sessions: [], bots: [] }, [DAY], null),
  }).failing;

describe('ToolAnalyticsResponseMapper failing rates', () => {
  // 57/800 is exactly 0.07125. Rounding the float `rate * 10_000` read
  // 712.4999… and drew 0.0712; the rate is the exact quotient, half up.
  it('rounds an exact half tie up, from the integer counts', () => {
    expect(failingOf([used('Bash', 800, 57)]).map((row) => row.rate)).toEqual([0.0713]);
  });

  it('keeps four places as a number, and an exact rate as it is', () => {
    const failing = failingOf([used('Read', 6, 2), used('Edit', 5, 5), used('Grep', 8, 2)]);
    expect(failing.map((row) => [row.tool, row.rate])).toEqual([
      ['Edit', 1],
      ['Read', 0.3333],
      ['Grep', 0.25],
    ]);
    for (const row of failing) expect(typeof row.rate).toBe('number');
  });

  // Both draw 0.0713, but 0.071251… failed more often than 0.07125: the
  // order is the unrounded rates', so the rounding never reshuffles the list.
  it('ranks by the unrounded rate, even where two rates round alike', () => {
    const failing = failingOf([used('Bash', 800, 57), used('Glob', 1_600_001, 114_001)]);
    expect(failing.map((row) => [row.tool, row.rate])).toEqual([
      ['Glob', 0.0713],
      ['Bash', 0.0713],
    ]);
  });

  it('divides large counts exactly', () => {
    const calls = Number.MAX_SAFE_INTEGER;
    expect(failingOf([used('Bash', calls, (calls - 1) / 2)]).map((row) => row.rate)).toEqual([0.5]);
    expect(failingOf([used('Read', 20_000_000_000, 1_425_000_000)])[0]?.rate).toBe(0.0713);
  });

  // A tool no agent reported on, or with too few reported calls, divides by
  // nothing worth reading: it is left out, never drawn as a rate.
  it('leaves out a tool with no reported calls or too few', () => {
    expect(failingOf([used('Bash', 9, null), used('Read', 4, 4)])).toEqual([]);
  });
});
