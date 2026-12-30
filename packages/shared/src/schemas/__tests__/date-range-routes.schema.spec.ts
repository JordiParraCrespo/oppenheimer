import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { addCalendarDays } from '../../time/index.js';
import {
  analyticsBreakdownQuerySchema,
  analyticsDays,
  analyticsLimitsQuerySchema,
  analyticsQuerySchema,
  analyticsToolsBreakdownQuerySchema,
  analyticsToolsQuerySchema,
  sessionAnalyticsBreakdownQuerySchema,
  sessionAnalyticsQuerySchema,
} from '../analytics.schema.js';
import { botAnalyticsQuerySchema } from '../bot-analytics.schema.js';
import { calendarRangeQuerySchema, googleCalendarEventsQuerySchema } from '../calendar.schema.js';
import { planStatsQuerySchema } from '../plan-stats.schema.js';
import { workAnalyticsQuerySchema, workMilestonesQuerySchema } from '../work-analytics.schema.js';

const FROM = '2026-01-01';
/** The last day of a range from `FROM` that covers `days`. */
const lastOf = (days: number) => addCalendarDays(FROM, days - 1);

/**
 * Most of these reads walk their range on every request, so a route that loses its
 * limit, or takes a neighbour's, reads years of logs. The limits are written out here
 * rather than imported: the constant handed to the wrong route is the slip.
 */
describe('the range each route reads', () => {
  it.each<[string, number, z.ZodType]>([
    ['/analytics', 366, analyticsQuerySchema],
    ['/analytics/breakdown', 366, analyticsBreakdownQuerySchema],
    ['/analytics/tools', 366, analyticsToolsQuerySchema],
    ['/analytics/tools/breakdown', 366, analyticsToolsBreakdownQuerySchema],
    ['/analytics/limits', 366, analyticsLimitsQuerySchema],
    ['/analytics/sessions', 90, sessionAnalyticsQuerySchema],
    ['/analytics/sessions/breakdown', 90, sessionAnalyticsBreakdownQuerySchema],
    ['/analytics/bots', 90, botAnalyticsQuerySchema],
    ['/plan/analytics', 90, workAnalyticsQuerySchema],
    ['/plan/analytics/milestones', 90, workMilestonesQuerySchema],
    ['/plan/stats', 371, planStatsQuerySchema],
  ])('%s takes %i days, in order, in a real zone', (_route, maxDays, schema) => {
    const pathsRefused = (query: object) =>
      schema
        .safeParse({ from: FROM, to: FROM, timeZone: 'UTC', group: 'sessions', ...query })
        .error?.issues.map(({ path }) => path) ?? [];

    expect(pathsRefused({ to: lastOf(maxDays) })).toEqual([]);
    expect(pathsRefused({ to: lastOf(maxDays + 1) })).toEqual([['from']]);
    expect(pathsRefused({ to: lastOf(0) })).toEqual([['to']]);
    expect(pathsRefused({ timeZone: 'Mars/Olympus' })).toEqual([['timeZone']]);
  });

  // The API refuses these with `CALENDAR_003`, which the console has words for; a schema that did
  // it first would answer a plain validation error.
  it('leaves the order and length of the calendar’s to the API', () => {
    expect(calendarRangeQuerySchema.safeParse({ from: FROM, to: lastOf(63) }).success).toBe(true);
    expect(calendarRangeQuerySchema.safeParse({ from: FROM, to: lastOf(0) }).success).toBe(true);
    expect(calendarRangeQuerySchema.safeParse({ from: '2026-02-31', to: FROM }).success).toBe(
      false,
    );
  });

  it('hands Google a zone that this runtime does not know', () => {
    const accepts = (timeZone: string) =>
      googleCalendarEventsQuerySchema.safeParse({ from: FROM, to: FROM, timeZone }).success;
    expect(accepts('Mars/Olympus')).toBe(true);
    expect(accepts('')).toBe(false);
    expect(accepts('x'.repeat(65))).toBe(false);
  });
});

// A chart draws one column for each: a day short, and today is missing from it.
describe('analyticsDays', () => {
  it('lists both ends and every day between', () => {
    expect(analyticsDays('2026-02-27', '2026-03-01')).toEqual([
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
    ]);
    expect(analyticsDays(FROM, FROM)).toEqual([FROM]);
  });
});
