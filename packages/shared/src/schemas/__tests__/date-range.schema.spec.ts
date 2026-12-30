import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { dateRangeOfAtMost, zonedDateRangeFields } from '../date-range.schema.js';

const weekSchema = z.object(zonedDateRangeFields).superRefine(dateRangeOfAtMost(7));
const pathsRefused = (from: string, to: string) =>
  weekSchema.safeParse({ from, to, timeZone: 'UTC' }).error?.issues.map(({ path }) => path) ?? [];

describe('a range of days', () => {
  it('takes one day, and as many as its limit with both ends counted', () => {
    expect(pathsRefused('2026-01-01', '2026-01-01')).toEqual([]);
    expect(pathsRefused('2026-01-01', '2026-01-07')).toEqual([]);
  });

  // The path is the parameter that a refused request names as the wrong one.
  it('refuses a day more at `from`, and a range that runs backwards at `to`', () => {
    expect(pathsRefused('2026-01-01', '2026-01-08')).toEqual([['from']]);
    expect(pathsRefused('2026-01-02', '2026-01-01')).toEqual([['to']]);
  });

  // Past the schema, a day that does not exist reaches Postgres as a `date` and ends in a 500.
  it('refuses a day that does not exist, at either end', () => {
    expect(pathsRefused('2026-02-31', '2026-03-01')).toContainEqual(['from']);
    expect(pathsRefused('2026-02-28', '2026-02-31')).toContainEqual(['to']);
  });
});
